/**
 * @api-source electron: app
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-11-19 (checked against the breaking-changes page; skill electron-api)
 */
import path from 'node:path';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { app } from 'electron';
import { dataRoot } from '../storageRoots';
import { getEngine, getVault } from './rustEngine';
import type { KnowledgeSlot } from '../../preload/types';
import { REGISTRY } from '../../shared/embeddingCatalog';
import { truncateAndNormalize } from '../../shared/embeddingSpace';
import { decideSlots } from '../../shared/slotCompat';

export interface KnowledgeSlotExt extends KnowledgeSlot {
  vencPassword?: string;
}

export const knowledgeSlots: KnowledgeSlotExt[] = [];
export const slotItemsCache: Map<string, any[]> = new Map();

let _activeProfile: any = null;
let _rustEngineReady = false;
// True when the engine refused the last load (the files were readable, the index was not built)
let _rustEngineLoadFailed = false;
let _rustEngineItemCount = 0;

// The embedding model the renderer has selected. Null until it says so: slots are then loaded as before, unchecked.
let _activeModel: { id: string; dimensions: number } | null = null;
// Set when the index holds shorter vectors than the model makes: a query is cut to this length before the search.
let _queryTruncateTo: number | null = null;
// The owner's switch (settings page): false means a dictionary that needs cutting is left out instead
let _allowTruncation = true;

export function getQueryTruncateTo() {
  return _queryTruncateTo;
}

/** Returns true when the model changed (the index must then be rebuilt) */
export function setActiveEmbeddingModel(modelId: string, allowTruncation = true): boolean {
  const entry = REGISTRY.models.find((m) => m.id === modelId);
  const next = entry?.dimensions ? { id: modelId, dimensions: entry.dimensions } : null;
  const changed = _activeModel?.id !== next?.id || _allowTruncation !== allowTruncation;
  _activeModel = next;
  _allowTruncation = allowTruncation;
  return changed;
}

export function getActiveProfile() {
  return _activeProfile;
}

/** How many knowledge files are in the vector index and how many are left out or unreadable */
export function getSlotUseCounts(): { used: number; out: number } {
  let used = 0;
  for (const s of knowledgeSlots) {
    const st = (s as KnowledgeSlotExt).compat?.state;
    if (st === 'ok' || st === 'approximate' || st === 'unverified' || st === 'unchecked') used++;
  }
  return { used, out: knowledgeSlots.length - used };
}

export function isRustEngineLoadFailed() {
  return _rustEngineLoadFailed;
}

export function isRustEngineReady() {
  return _rustEngineReady;
}

export function getRustEngineItemCount() {
  return _rustEngineItemCount;
}

/**
 * The guideline that goes with a knowledge file: looked up by name next to the file, then in the other folders in order.
 * `namedAfter` gives the name to match when the file was copied under a new one.
 * Generic names (profile.json and the like) count only next to the file: the other folders are shared by many files.
 */
export function resolveProfilePathForKb(kbPath: string, otherDirs: string[] = [], namedAfter: string = kbPath): string | null {
  const baseName = path.basename(namedAfter);

  const core = baseName
    .replace(/^kb_/, '')
    .replace(/_knowledge_base\.json$/i, '')
    .replace(/\.json$/i, '');

  const ownNames = [
    `guideline_${core}.json`,
    `preset_${core}.json`,
    `${core}_guideline.json`,
    `${core}_preset.json`,
    `${core}_profile.json`
  ];
  const besideNames = [...ownNames, 'guideline.json', 'preset.json', 'profile.json'];

  const places = [
    { dir: path.dirname(kbPath), names: besideNames },
    ...otherDirs.map((dir) => ({ dir, names: ownNames }))
  ];
  for (const { dir, names } of places) {
    for (const name of names) {
      const p = path.join(dir, name);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

/**
 * Hand the profile file to the Rust linter (validateSync / validate). Previously Edit only
 * kept the profile in TS (substring checks in semantics:query), so the engine ran with an
 * empty Profile. Engine >= this change adapts guideline_*.json and keeps the
 * loaded KB; failure is non-fatal (TS-side checks still run).
 */
async function pushProfileToEngine(profilePath: string, data: any): Promise<void> {
  const engine: any = getEngine();
  if (!engine || typeof engine.loadProfile !== 'function') return;
  if (Array.isArray(data?.rules) && data.rules.length === 0) return; // preset/template-only file: nothing for the linter
  try {
    await engine.loadProfile(profilePath);
    console.log(`[App] Rust linter profile loaded: ${path.basename(profilePath)}`);
  } catch (err: any) {
    console.warn(`[App] Rust linter did not accept ${path.basename(profilePath)}: ${err?.message || err}`);
  }
}

/**
 * Tells a Guideline file (the lint file; internally still called a profile) from a knowledge file by what is inside, not by the file name or folder: a profile is an
 * object with a rules list; anything with entries that carry vectors is a knowledge file, also when it has rules
 * too. Encrypted and unreadable files count as knowledge files (the slot path reports them).
 * An explicit top-level `kind` ("guideline" or "knowledge") decides first. Without it, a Guideline is recognised by a
 * top-level `rules` array: a file that keeps its rules nested is classed as a knowledge file (design doc 15.2 #9).
 */
export async function detectFileKind(filePath: string): Promise<'profile' | 'knowledge'> {
  if (filePath.toLowerCase().endsWith('.venc')) return 'knowledge';
  try {
    const data = JSON.parse(await fsPromises.readFile(filePath, 'utf-8'));
    if (data && !Array.isArray(data) && data.kind === 'guideline') return 'profile';
    if (data && !Array.isArray(data) && data.kind === 'knowledge') return 'knowledge';
    if (!data || Array.isArray(data) || !Array.isArray(data.rules)) return 'knowledge';
    return normalizeKbPayload(data).items.length > 0 ? 'knowledge' : 'profile';
  } catch {
    return 'knowledge';
  }
}

export async function loadProfileFile(profilePath: string): Promise<any> {
  try {
    if (fs.existsSync(profilePath)) {
      const text = await fsPromises.readFile(profilePath, 'utf-8');
      let data = JSON.parse(text);
      if (Array.isArray(data)) {
        const firstItem = data[0];
        const defaultDoc = firstItem?.formal_medical_output?.clinical_history_and_findings
          || firstItem?.template?.default_text
          || firstItem?.description
          || '';
        data = {
          profile_id: path.basename(profilePath, '.json'),
          domain_name: `${path.basename(profilePath, '.json')} (${data.length} models)`,
          description: `Loaded ${data.length} clinical templates`,
          template: {
            default_text: defaultDoc
          },
          rules: []
        };
      }
      console.log(`[App] Loaded Lint Profile from ${path.basename(profilePath)}: ${data.domain_name || data.profile_id || 'OK'}`);
      await pushProfileToEngine(profilePath, data);
      return data;
    }
  } catch (err) {
    console.warn(`[App] Failed to read profile at ${profilePath}:`, err);
  }
  return null;
}

/**
 * Mirror of vect-or-generate/core/compiler/projectV2.mjs#normalizeKbPayload (keep in sync;
 * shared fixture: vect-or-generate/tests/migrate.test.mjs Test 6).
 * Accepts every KB shape Generate emits and returns the flat item array that
 * vect-or-engine's load_knowledge_base expects ({ id, vector, ...metadata }).
 * Previously only a top-level array was accepted, so Generate's compiled payload
 * ({ domain, entities[] }) and schema v2 ({ concepts[] }) loaded as 0 items without an error.
 */
export function normalizeKbPayload(payload: any): { items: any[]; format: string; skipped: number; textOnly: boolean } {
  if (Array.isArray(payload)) return { items: payload, format: 'array', skipped: 0, textOnly: false };
  if (payload && Array.isArray(payload.concepts)) {
    const concepts: any[] = payload.concepts;
    let facet: string | null = null;
    for (const c of concepts) {
      const e = (c.embeddings || []).find((x: any) => Array.isArray(x.vector) && x.vector.length > 0);
      if (e) { facet = e.facet; break; }
    }
    // No concept carries a vector: a text-only dictionary. Its items keep the text and have no vector.
    const textOnly = concepts.length > 0 && facet === null;
    const readingBySense = new Map<string, string>();
    for (const f of Array.isArray(payload.forms) ? payload.forms : []) {
      const r = Array.isArray(f.reading) && f.reading[0] ? f.reading[0].value : undefined;
      if (r) for (const sid of f.senses || []) readingBySense.set(sid, r);
    }
    const items: any[] = [];
    let skipped = 0;
    for (const c of concepts) {
      const emb = textOnly ? null : (c.embeddings || []).find((e: any) => e.facet === facet && Array.isArray(e.vector) && e.vector.length > 0);
      if (!textOnly && !emb) { skipped++; continue; }
      const labels: any[] = c.labels || [];
      const pref = labels.find((l) => l.kind === 'pref') || labels[0];
      const sense = (c.senses || [])[0];
      const code = (c.notations || []).find((n: any) => n.scheme && n.scheme !== 'legacy-id');
      items.push({
        id: c.id,
        name: pref ? pref.text : c.id,
        reading: (sense && readingBySense.get(sense.id)) || '',
        definition: sense ? sense.definition : '',
        code: code ? `${code.scheme}: ${code.value}` : '',
        synonyms: labels.filter((l) => l.kind === 'alt').map((l) => l.text),
        category: c.category || '',
        facet: c.facet || 'F.concept',
        embeddingFacet: facet,
        ...(pref && pref.provenance ? { provenance: pref.provenance } : {}),
        ...(emb ? { vector: emb.vector } : {})
      });
    }
    return { items, format: 'concepts', skipped, textOnly };
  }
  if (payload && Array.isArray(payload.entities)) return { items: payload.entities, format: 'entities', skipped: 0, textOnly: false };
  return { items: [], format: 'unknown', skipped: 0, textOnly: false };
}

export async function readStrippedKnowledgeItems(targetPath: string): Promise<any[]> {
  if (!targetPath || !fs.existsSync(targetPath)) return [];
  try {
    const content = await fsPromises.readFile(targetPath, 'utf-8');
    const list = normalizeKbPayload(JSON.parse(content)).items;
    return list.map((item: any) => {
      const { vector, ...rest } = item;
      return rest;
    });
  } catch {
    return [];
  }
}

/** The header fields that say which embedding space the vectors are in, and which version the file is (absent in old dictionaries) */
function readSpaceHeader(payload: any): { spaceId?: string; model?: string; knowledgeVersion?: string; generatorVersion?: string } {
  if (!payload || Array.isArray(payload)) return {};
  return {
    ...(typeof payload.spaceId === 'string' ? { spaceId: payload.spaceId } : {}),
    ...(typeof payload.model === 'string' ? { model: payload.model } : {}),
    ...(typeof payload.knowledgeVersion === 'string' ? { knowledgeVersion: payload.knowledgeVersion } : {}),
    ...(typeof payload.generatorVersion === 'string' ? { generatorVersion: payload.generatorVersion } : {})
  };
}

function logNormalized(slotName: string, payload: any): any[] {
  const n = normalizeKbPayload(payload);
  if (n.format === 'unknown') console.warn(`[App] ${slotName}: unrecognized KB shape, 0 items loaded`);
  if (n.skipped > 0) console.warn(`[App] ${slotName}: ${n.skipped} concept(s) without a usable embedding were skipped`);
  return n.items;
}

/** One readable slot; innerMismatch is true when its own items do not all have the same vector length */
type LoadedSlot = { slot: KnowledgeSlotExt; items: any[]; header: { spaceId?: string; model?: string; knowledgeVersion?: string; generatorVersion?: string }; dimension: number; innerMismatch: boolean };

/**
 * Decides, per slot, whether its vectors can enter the one combined index of the selected model, and cuts the ones
 * that need it. Sets slot.compat for the UI. A slot of another embedding space is left out (its entries still serve
 * the dictionary text search); the others stay in use.
 */
function selectSlotsForIndex(loaded: LoadedSlot[]): any[] {
  const decision = decideSlots(
    loaded.map((l) => ({ header: l.header, dimension: l.dimension, innerMismatch: l.innerMismatch })),
    _activeModel,
    _allowTruncation
  );
  _queryTruncateTo = decision.queryCutTo;
  const items: any[] = [];
  loaded.forEach((l, i) => {
    const v = decision.verdicts[i];
    l.slot.compat = { ...v.compat, kbModel: l.header.model || l.header.spaceId, kbDimension: l.dimension, ...(_activeModel ? { modelId: _activeModel.id, modelDimension: _activeModel.dimensions } : {}) };
    l.slot.version = { knowledgeVersion: l.header.knowledgeVersion, generatorVersion: l.header.generatorVersion };
    if (!v.inIndex) {
      console.warn(`[App] ${l.slot.name} left out of the vector index (${v.compat.reason})`);
      return;
    }
    // slotId tags each item with its dictionary, so the renderer can apply a per-dictionary threshold and limit
    const slotId = l.slot.id;
    items.push(...(v.cutTo
      ? l.items.map((it: any) => ({ ...it, slotId, vector: truncateAndNormalize(it.vector, v.cutTo as number) }))
      : l.items.map((it: any) => ({ ...it, slotId }))));
  });
  return items;
}

export async function reloadCombinedKnowledgeIndex(): Promise<number> {
  const engine = getEngine();
  if (!engine) return 0;

  if (knowledgeSlots.length === 0) {
    _rustEngineReady = false;
    _rustEngineItemCount = 0;
    return 0;
  }

  _rustEngineLoadFailed = false;
  const _vault = getVault();
  // One entry per readable slot; the decision on which of them enter the index comes after all are read
  const loaded: LoadedSlot[] = [];

  for (const slot of knowledgeSlots) {
    // A slot that cannot be read this time must not keep the state of an earlier load
    delete slot.compat;
    slotItemsCache.delete(slot.id);
    try {
      if (fs.existsSync(slot.filePath)) {
        let payload: any;

        if (slot.filePath.endsWith('.venc')) {
          if (!_vault) {
            console.warn(`[App] Vault not ready, cannot decrypt ${slot.name}`);
            slot.compat = { state: 'unreadable', reason: 'locked' };
            continue;
          }
          if (!slot.vencPassword) {
            console.warn(`[App] No password stored for encrypted slot ${slot.name}`);
            slot.compat = { state: 'unreadable', reason: 'locked' };
            continue;
          }
          const rawBuf = await fsPromises.readFile(slot.filePath);
          payload = await _vault.decryptKnowledgeBase(rawBuf, slot.vencPassword);
        } else {
          payload = JSON.parse(await fsPromises.readFile(slot.filePath, 'utf-8'));
        }
        const parsed = logNormalized(slot.name, payload);

        slotItemsCache.set(slot.id, parsed.map((it: any) => {
          const { vector, ...rest } = it;
          return rest;
        }));
        const lengths = new Set(parsed.map((it: any) => (Array.isArray(it.vector) ? it.vector.length : 0)));
        const first = parsed[0]?.vector;
        loaded.push({ slot, items: parsed, header: readSpaceHeader(payload), dimension: Array.isArray(first) ? first.length : 0, innerMismatch: lengths.size > 1 });
      } else {
        slot.compat = { state: 'unreadable', reason: 'missing' };
      }
    } catch (e: any) {
      console.warn(`[App] Error reading slot ${slot.id} (${slot.name}):`, e?.message || e);
      // An encrypted file that fails here is most often a wrong password; any other file has a damaged or foreign format
      slot.compat = { state: 'unreadable', reason: slot.filePath.endsWith('.venc') ? 'locked' : 'format' };
    }
  }

  const allItems = selectSlotsForIndex(loaded);
  if (allItems.length === 0) {
    // Every slot was left out. The engine keeps its previous index when given an empty file, so say not-ready instead.
    _rustEngineReady = false;
    _rustEngineItemCount = 0;
    return 0;
  }

  try {
    // The decrypted items go to the engine as text in memory; no file is written
    const count = await engine.loadKnowledgeBaseFromString(JSON.stringify(allItems));
    await engine.buildIndex();
    _rustEngineReady = true;
    _rustEngineLoadFailed = false;
    _rustEngineItemCount = count;
    console.log(`[App] Successfully rebuilt combined HNSW index across ${knowledgeSlots.length} slot(s) with ${count} total items`);
    return count;
  } catch (err) {
    console.error("[App] Failed to rebuild combined HNSW index:", err);
    // The engine may still answer from the previous index; say not-ready instead
    _rustEngineReady = false;
    _rustEngineLoadFailed = true;
    _rustEngineItemCount = 0;
    return 0;
  }
}

function getCombinedKbTempPath(): string {
  return path.join(dataRoot(), 'combined_knowledge_base.json');
}

/** Deletes the plaintext hand-off file that versions up to 0.3.22 left in the user data folder; run at startup. */
export async function removeCombinedKbTempFile(): Promise<void> {
  try {
    await fsPromises.rm(getCombinedKbTempPath(), { force: true });
  } catch (e: any) {
    console.warn('[App] Could not remove combined_knowledge_base.json:', e?.message || e);
  }
}

export function setActiveProfile(profile: any) {
  _activeProfile = profile;
}

export function resetActiveProfile() {
  _activeProfile = null;
}

export function clearKnowledgeSlots() {
  knowledgeSlots.length = 0;
  slotItemsCache.clear();
}
