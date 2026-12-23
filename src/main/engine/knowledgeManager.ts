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
import { isSeparateVectorsPayload, isV3SchemaVersion, loadSeparateVectors, type KbVectorTable } from './kbSeparateVectors';
import { isPackagePath, packageDirOf, packageStamp, V4PackageError } from './v4Package';
import { getModelFolderState } from '../embeddingModelStore';
import { searchHost, SearchProcessGone, type ModelSpec, type ModelState, type PackageLoad, type PackageVectors, type PlainItem, type PlainVectors } from '../search/searchHost';

export interface KnowledgeSlotExt extends KnowledgeSlot {
  vencPassword?: string;
}

export const knowledgeSlots: KnowledgeSlotExt[] = [];

// WHY: the renderer is not trusted with secrets. Main keeps vencPassword so a reload can decrypt; every reply to the renderer gets this copy without it.
export function slotsForRenderer(): KnowledgeSlot[] {
  return knowledgeSlots.map(({ vencPassword, ...rest }) => rest);
}

// Per slot, the embedding profile whose vectors the last load read (v3 separate-vectors files only)
const slotVectorProfile: Map<string, string> = new Map();

let _activeProfile: any = null;
// The embedding model the renderer has selected. Null until it says so: slots are then loaded as before, unchecked.
let _activeModel: { id: string; dimensions: number } | null = null;
// The owner's switch (settings page): false means a dictionary that needs cutting is left out instead
let _allowTruncation = true;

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

/** True when the search process stopped too often and is not started again */
export function isKnowledgeLoadFailed() {
  return searchHost.hasFailed();
}

/** True when at least one dictionary can be searched */
export function isKnowledgeReady() {
  return !searchHost.hasFailed() && getKnowledgeCount() > 0;
}

/** Concepts in all loaded dictionaries */
export function getKnowledgeCount() {
  return knowledgeSlots.reduce((n, s) => n + (loaded.get(s.id)?.count ?? 0), 0);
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
 * kept the profile in TS (substring checks of the search alerts), so the engine ran with an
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
  if (isPackagePath(filePath)) return 'knowledge';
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

export type NormalizedKb = { items: any[]; format: string; skipped: number; textOnly: boolean };

/**
 * Mirror of vect-or-generate/core/compiler/projectV2.mjs#normalizeKbPayload (keep in sync;
 * shared fixture: vect-or-generate/tests/migrate.test.mjs Test 6). The v3 branches are Editor-only until Generate
 * reads v3.
 * Accepts every KB shape Generate emits and returns the flat item array ({ id, vector, ...metadata }). v4 packages do
 * not come here: the search process reads them.
 * Previously only a top-level array was accepted, so Generate's compiled payload
 * ({ domain, entities[] }) and schema v2 ({ concepts[] }) loaded as 0 items without an error.
 * A v3 payload in the separate-vectors shape gets its vectors from `vectors` (loadSeparateVectors); without them it
 * loads text-only. Pure: no file access.
 */
export function normalizeKbPayload(payload: any, vectors: KbVectorTable | null = null): NormalizedKb {
  if (Array.isArray(payload)) return { items: payload, format: 'array', skipped: 0, textOnly: false };
  if (payload && Array.isArray(payload.concepts) && isV3SchemaVersion(payload.schemaVersion)) return normalizeV3(payload, vectors);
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
      items.push({
        id: c.id,
        name: pref ? pref.text : c.id,
        reading: (sense && readingBySense.get(sense.id)) || '',
        definition: sense ? sense.definition : '',
        code: codeOf(c),
        synonyms: labels.filter((l) => l.kind === 'alt').map((l) => l.text),
        category: c.category || '',
        facet: c.facet || 'F.concept',
        embeddingFacet: facet,
        ...(provenanceOf(pref, c) ? { provenance: provenanceOf(pref, c) } : {}),
        ...(emb ? { vector: emb.vector } : {})
      });
    }
    return { items, format: 'concepts', skipped, textOnly };
  }
  if (payload && Array.isArray(payload.entities)) return { items: payload.entities, format: 'entities', skipped: 0, textOnly: false };
  return { items: [], format: 'unknown', skipped: 0, textOnly: false };
}

/** The first provenance object among the given owners (pref label, concept, chosen definition; v3 I6 allows all three) */
function provenanceOf(...owners: any[]): any {
  for (const o of owners) if (o && o.provenance && typeof o.provenance === 'object' && !Array.isArray(o.provenance)) return o.provenance;
  return undefined;
}

function codeOf(c: any): string {
  const code = (c.notations || []).find((n: any) => n.scheme && n.scheme !== 'legacy-id');
  return code ? `${code.scheme}: ${code.value}` : '';
}

/** The first of `list` whose language tag equals `lang`, else whose primary subtag equals it (ja-JP and ja), else none */
function byLanguage<T>(list: T[], lang: string, tagOf: (x: T) => unknown): T | undefined {
  if (!lang) return undefined;
  const want = lang.toLowerCase();
  const tag = (x: T) => (typeof tagOf(x) === 'string' ? (tagOf(x) as string).toLowerCase() : '');
  return list.find((x) => tag(x) === want) ?? list.find((x) => tag(x) !== '' && tag(x).split('-')[0] === want.split('-')[0]);
}

/**
 * v3 (vect-or-generate/schemas/knowledge_base.schema.v3.json and knowledge_base.schema.v3-separate-vectors.json) to the
 * same flat items as v2.
 * Name: pref label in the lexicon language, else the first pref, else the first label. Definition: concepts[].definition[]
 * (D6) in the lexicon language, else the first. Reading: the first form with a reading among the concept's members,
 * then among the forms that point to one of its senses.
 */
function normalizeV3(payload: any, vectors: KbVectorTable | null): NormalizedKb {
  // Non-object entries (null, numbers, strings) are passed over, so one bad entry does not make the file unreadable
  const objs = (x: unknown): any[] => (Array.isArray(x) ? x.filter((v) => v !== null && typeof v === 'object' && !Array.isArray(v)) : []);
  const concepts = objs(payload.concepts);
  const badConcepts = payload.concepts.length - concepts.length;
  const lang = typeof payload.lexicon?.language === 'string' ? payload.lexicon.language : '';
  const readingOf = (f: any): string | undefined => {
    const r = objs(f.reading)[0]?.value;
    return typeof r === 'string' && r ? r : undefined;
  };
  const readingByForm = new Map<string, string>();
  const readingBySense = new Map<string, string>();
  for (const f of objs(payload.forms)) {
    const r = readingOf(f);
    if (!r) continue;
    if (typeof f.id === 'string' && !readingByForm.has(f.id)) readingByForm.set(f.id, r);
    for (const sid of Array.isArray(f.senses) ? f.senses : []) if (typeof sid === 'string' && !readingBySense.has(sid)) readingBySense.set(sid, r);
  }

  const separate = isSeparateVectorsPayload(payload);
  let facet: string | null = null;
  if (separate) {
    if (vectors) {
      const profile = objs(payload.embeddingProfiles).find((p) => p.profileId === vectors.profileId);
      facet = profile?.facet ?? vectors.profileId;
    }
  } else {
    // The header's space first, so the vectors match the header that decides their compatibility; else the first found
    const hasVector = (e: any) => Array.isArray(e.vector) && e.vector.length > 0;
    const headerSpace = payload.embedding?.spaceId;
    if (headerSpace && concepts.some((c) => objs(c.embeddings).some((e) => e.facet === headerSpace && hasVector(e)))) facet = headerSpace;
    else for (const c of concepts) {
      const e = objs(c.embeddings).find(hasVector);
      if (e) { facet = e.facet; break; }
    }
  }
  const textOnly = concepts.length > 0 && facet === null;

  const vectorOf = (c: any): number[] | null => {
    if (textOnly) return null;
    const embs = objs(c.embeddings);
    if (separate && vectors) {
      const ref = embs.find((e) => e.profileId === vectors.profileId);
      if (!ref || !Number.isInteger(ref.rowIndex) || ref.rowIndex < 0 || ref.rowIndex >= vectors.rowCount) return null;
      const start = ref.rowIndex * vectors.dimension;
      return Array.from(vectors.data.subarray(start, start + vectors.dimension));
    }
    const emb = embs.find((e) => e.facet === facet && Array.isArray(e.vector) && e.vector.length > 0);
    return emb ? emb.vector : null;
  };

  const items: any[] = [];
  let skipped = badConcepts;
  for (const c of concepts) {
    const vector = vectorOf(c);
    if (!textOnly && !vector) { skipped++; continue; }
    const labels = objs(c.labels);
    const prefs = labels.filter((l) => l.kind === 'pref');
    const pref = byLanguage(prefs, lang, (l) => l.lang) || prefs[0] || labels[0];
    const defs = objs(c.definition);
    const def = byLanguage(defs, lang, (d) => d.language) || defs[0];
    const senseIds = objs(c.senses).map((s) => s.id);
    const memberReading = (Array.isArray(c.members) ? c.members : []).map((id: unknown) => (typeof id === 'string' ? readingByForm.get(id) : undefined)).find(Boolean);
    const senseReading = senseIds.map((sid) => (typeof sid === 'string' ? readingBySense.get(sid) : undefined)).find(Boolean);
    items.push({
      id: c.id,
      name: pref ? pref.text : c.id,
      reading: memberReading || senseReading || '',
      definition: def && typeof def.gloss === 'string' ? def.gloss : '',
      code: codeOf({ notations: objs(c.notations) }),
      synonyms: labels.filter((l) => l.kind === 'alt').map((l) => l.text),
      category: c.category || '',
      facet: c.facet || 'F.concept',
      embeddingFacet: facet,
      // The source shown with a result (04-04 L10-2): the pref label's, else the concept's, else the chosen definition's
      ...(provenanceOf(pref, c, def) ? { provenance: provenanceOf(pref, c, def) } : {}),
      ...(vector ? { vector } : {})
    });
  }
  return { items, format: separate ? 'v3-separate' : 'v3', skipped, textOnly };
}

/**
 * Reads a plain-JSON knowledge file and normalizes it, with the vectors of the v3 separate-vectors shape resolved
 * from the safetensors file next to it. `vectorProfileId` names the embedding profile whose vectors were loaded.
 * Throws when the JSON cannot be read or parsed. Encrypted (.venc) files and v4 packages do not go through here.
 */
export async function loadKnowledgeJson(filePath: string): Promise<{ payload: any; normalized: NormalizedKb; vectorProfileId?: string }> {
  const payload = JSON.parse(await fsPromises.readFile(filePath, 'utf-8'));
  const vectors = await loadSeparateVectors(filePath, payload);
  return { payload, normalized: normalizeKbPayload(payload, vectors), ...(vectors ? { vectorProfileId: vectors.profileId } : {}) };
}

/** Reads and checks a package in the search process, before it is copied or listed. Throws V4PackageError with the reason */
export async function checkPackage(dir: string): Promise<{ count: number }> {
  try {
    return await searchHost.request('check-package', { dir });
  } catch (err: any) {
    if (!err?.errorCode) throw err;
    throw Object.assign(new V4PackageError(err.errorCode, dir, err.errorParams?.detail ?? ''), { message: err.message });
  }
}

/** Ends one add or import: what was parsed for the check and not loaded is released */
export function dropCheckedPackages(): void {
  void searchHost.request('drop-checked', {}).catch(() => {});
}

type SpaceHeader = { spaceId?: string; model?: string; knowledgeVersion?: string; generatorVersion?: string };

/**
 * Who the dictionary is: the lexicon @id it states (the stable key of the per-dictionary weight, 04-04 Q1 / M-1: weights
 * are per lexicon) and the names of its sources by id (v3 `sources[]`, so a result's provenance.sourceId can be shown as a
 * name, 04-04 L10-2). Both are absent when the file does not state them (v2 and older). Pure.
 */
export function readSlotIdentity(payload: any): { lexiconId?: string; sourceNames?: Record<string, string> } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  const lexiconId = typeof payload.lexicon?.['@id'] === 'string' && payload.lexicon['@id'] ? payload.lexicon['@id'] : undefined;
  const sourceNames: Record<string, string> = {};
  for (const s of Array.isArray(payload.sources) ? payload.sources : []) {
    if (s && typeof s.id === 'string' && s.id && typeof s.name === 'string' && s.name) sourceNames[s.id] = s.name;
  }
  return {
    ...(lexiconId !== undefined ? { lexiconId } : {}),
    ...(Object.keys(sourceNames).length > 0 ? { sourceNames } : {})
  };
}

/**
 * The header fields that say which embedding space the vectors are in, and which version the file is (absent in old
 * dictionaries). v3 keeps the space in `embedding` (inline) or in the embedding profile whose vectors were loaded
 * (separate vectors); knowledgeVersion falls back to lexicon.version, which the v3 schema keeps equal to it.
 */
function readSpaceHeader(payload: any, vectorProfileId?: string): SpaceHeader {
  if (!payload || Array.isArray(payload)) return {};
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
  let space: any = payload;
  if (isV3SchemaVersion(payload.schemaVersion) && Array.isArray(payload.concepts)) {
    space = isSeparateVectorsPayload(payload)
      ? payload.embeddingProfiles.find((p: any) => p?.profileId === vectorProfileId) || {}
      : payload.embedding || {};
  }
  const spaceId = str(space.spaceId);
  const model = str(space.model);
  const knowledgeVersion = str(payload.knowledgeVersion) ?? (isV3SchemaVersion(payload.schemaVersion) ? str(payload.lexicon?.version) : undefined);
  const generatorVersion = str(payload.generatorVersion);
  return {
    ...(spaceId !== undefined ? { spaceId } : {}),
    ...(model !== undefined ? { model } : {}),
    ...(knowledgeVersion !== undefined ? { knowledgeVersion } : {}),
    ...(generatorVersion !== undefined ? { generatorVersion } : {})
  };
}

/**
 * The header fields the sidebar shows for one knowledge file. v2 and older files: the top-level fields as before.
 * v3: version from knowledgeVersion or lexicon.version; dimension and metric from `embedding` (inline) or from the
 * embedding profile whose vectors were loaded (separate vectors; null when none was). Metric is shown only when the
 * file states it. Pure.
 */
export function readSlotInfoHeader(payload: any, vectorProfileId?: string): Record<string, any> {
  const pick = (key: string) => (payload && payload[key] !== undefined ? payload[key] : null);
  const header: Record<string, any> = {
    domain: pick('domain'),
    version: pick('version'),
    dimension: pick('dimension'),
    metric: pick('metric'),
    fidelity_score: pick('fidelity_score'),
    is_sanitized: pick('is_sanitized'),
    schemaVersion: pick('schemaVersion'),
  };
  if (!payload || Array.isArray(payload) || !isV3SchemaVersion(payload.schemaVersion) || !Array.isArray(payload.concepts)) return header;
  const space = isSeparateVectorsPayload(payload)
    ? payload.embeddingProfiles.find((p: any) => vectorProfileId !== undefined && p?.profileId === vectorProfileId)
    : payload.embedding;
  return {
    ...header,
    version: readSpaceHeader(payload).knowledgeVersion ?? null,
    dimension: Number.isInteger(space?.dimension) ? space.dimension : null,
    metric: typeof space?.metric === 'string' ? space.metric : null,
  };
}

/** The embedding profile whose vectors the last load read for this slot (v3 separate-vectors files only) */
export function getSlotVectorProfileId(slotId: string): string | undefined {
  return slotVectorProfile.get(slotId);
}

function logNormalized(slotName: string, n: NormalizedKb): any[] {
  if (n.format === 'unknown') console.warn(`[App] ${slotName}: unrecognized KB shape, 0 items loaded`);
  if (n.skipped > 0) console.warn(`[App] ${slotName}: ${n.skipped} concept(s) without a usable embedding were skipped`);
  return n.items;
}

/** What main keeps of an older format file between two loads; its items are not kept */
interface Facts {
  header: SpaceHeader;
  dimension: number;
  innerMismatch: boolean;
  identity: { lexiconId?: string; sourceNames?: Record<string, string> };
  count: number;
}

/** What the search process holds of one slot */
interface Loaded {
  /** File or package stamp; a change loads the dictionary again */
  textKey: string;
  /** Model and cut of an older format; a change sends its vectors again */
  vectorKey?: string;
  count: number;
  facts?: Facts;
  package?: PackageLoad;
}

const loaded = new Map<string, Loaded>();

const stampOfFile = async (file: string): Promise<string> => {
  const s = await fsPromises.stat(file).catch(() => null);
  return `${s?.size}:${s?.mtimeMs}`;
};

/** The file, and the files next to it: a v3 separate-vectors file takes its vectors from one of them */
async function stampOfSlot(slot: KnowledgeSlotExt): Promise<string> {
  if (slot.filePath.endsWith('.json')) {
    const dir = path.dirname(slot.filePath);
    const beside = (await fsPromises.readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith('.safetensors')).sort();
    const stamps = await Promise.all(beside.map(async (n) => `${n}:${await stampOfFile(path.join(dir, n))}`));
    return [slot.filePath, await stampOfFile(slot.filePath), ...stamps].join('|');
  }
  return `${slot.filePath}|${await stampOfFile(slot.filePath)}`;
}

interface Read {
  items: any[];
  facts: Facts;
  profileId?: string;
}

/** Reads, decrypts and normalizes an older format file */
async function readSlot(slot: KnowledgeSlotExt): Promise<Read> {
  let payload: any;
  let normalized: NormalizedKb;
  let vectorProfileId: string | undefined;
  if (slot.filePath.endsWith('.venc')) {
    const raw = await fsPromises.readFile(slot.filePath);
    payload = await getVault()!.decryptKnowledgeBase(raw, slot.vencPassword as string);
    // The separate-vectors shape is not resolved for encrypted files: such a file loads text-only
    normalized = normalizeKbPayload(payload);
  } else {
    ({ payload, normalized, vectorProfileId } = await loadKnowledgeJson(slot.filePath));
  }
  const items = logNormalized(slot.name, normalized);
  const lengths = new Set(items.map((it: any) => (Array.isArray(it?.vector) ? it.vector.length : 0)));
  const first = items[0]?.vector;
  return {
    items,
    profileId: vectorProfileId,
    facts: {
      header: readSpaceHeader(payload, vectorProfileId),
      dimension: Array.isArray(first) ? first.length : 0,
      innerMismatch: lengths.size > 1,
      identity: readSlotIdentity(payload),
      count: items.length
    }
  };
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
// WHY the order: the one the page used before the search moved to its own process, so an item keeps its name
const firstText = (...values: unknown[]): string => values.map(text).find(Boolean) ?? '';
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : []);

/** The items as the search process takes them. WHY the types are checked: older files hold anything */
function plainItems(items: any[]): PlainItem[] {
  return items.map((it: any, i) => ({
    id: it?.id !== undefined && it.id !== null && it.id !== '' ? String(it.id) : `#${i}`,
    name: firstText(it?.title, it?.name, it?.label, it?.prefLabel, it?.term, it?.text) || String(it?.id ?? ''),
    reading: firstText(it?.reading, it?.name_kana, it?.metadata?.name_kana),
    definition: firstText(it?.description, it?.comment, it?.summary, it?.definition),
    synonyms: texts(it?.synonyms),
    code: text(it?.code),
    category: text(it?.category),
    ...(text(it?.partOfSpeech) ? { partOfSpeech: it.partOfSpeech } : {}),
    ...(texts(it?.examples).length ? { examples: texts(it.examples) } : {}),
    ...(it?.relations && typeof it.relations === 'object' ? { relations: it.relations } : {}),
    ...(it?.proposedRelations && typeof it.proposedRelations === 'object' ? { proposedRelations: it.proposedRelations } : {}),
    ...(text(it?.provenance?.sourceId) ? { provenance: { sourceId: it.provenance.sourceId } } : {})
  }));
}

/** One array of unit vectors, rows in the order of refs, cut to `cutTo` when the model is shorter or longer */
function plainVectors(plain: PlainItem[], items: any[], cutTo?: number): PlainVectors | null {
  const dimensions = cutTo ?? items.find((it) => Array.isArray(it?.vector))?.vector.length ?? 0;
  if (!dimensions) return null;
  const seen = new Set<string>();
  const refs: string[] = [];
  const data = new Float32Array(items.length * dimensions);
  items.forEach((it, i) => {
    const vector = it?.vector;
    if (!Array.isArray(vector) || vector.length < dimensions || seen.has(plain[i].id)) return;
    seen.add(plain[i].id);
    data.set(truncateAndNormalize(vector, dimensions), refs.length * dimensions);
    refs.push(plain[i].id);
  });
  return { refs, data: data.subarray(0, refs.length * dimensions), dimensions };
}

const activeSpec = () => (_activeModel ? { modelId: _activeModel.id, modelDimension: _activeModel.dimensions } : {});

/** The state of a package: its vectors are in use, made with another model, or it serves text search only */
function applyPackage(slot: KnowledgeSlotExt, pkg: PackageLoad): void {
  const v = pkg.vectors;
  const kb = v.model ? { kbModel: v.model, kbDimension: v.dimension } : {};
  slot.lexiconId = pkg.lexiconId;
  slot.sourceNames = pkg.sourceNames;
  slot.itemCount = pkg.count;
  slot.version = { knowledgeVersion: pkg.knowledgeVersion };
  slot.textOnly = v.state !== 'loaded' && v.state !== 'unchecked';
  if (v.state === 'loaded') slot.compat = { state: 'ok', ...kb, ...activeSpec() };
  else if (v.state === 'unchecked') slot.compat = { state: 'unchecked' };
  else slot.compat = { state: 'excluded', reason: v.state === 'mismatch' ? 'space-mismatch' : 'no-vectors', ...kb, ...activeSpec() };
}

function unreadable(slot: KnowledgeSlotExt, err: any): void {
  console.warn(`[App] Error reading slot ${slot.id} (${slot.name}):`, err?.message || err);
  // An encrypted file that fails here is most often a wrong password; any other file has a damaged or foreign format
  slot.compat = { state: 'unreadable', reason: slot.filePath.endsWith('.venc') ? 'locked' : 'format' };
  // WHY the code travels with the state: a refused package then says why after a reload too
  if (err?.errorCode) Object.assign(slot.compat, { errorCode: err.errorCode, errorParams: err.errorParams });
}

async function forget(slotId: string): Promise<void> {
  if (!loaded.delete(slotId)) return;
  slotVectorProfile.delete(slotId);
  try {
    await searchHost.request('remove', { slotId });
  } catch (err) {
    // WHY ignored: a process that is gone holds nothing, so the dictionary is removed already
    if (!(err instanceof SearchProcessGone)) throw err;
  }
}

/** Brings the search process to the list of slots: only what is new or changed is loaded, only what is gone is removed */
async function reload(from: Map<string, string>): Promise<number> {
  for (const id of [...loaded.keys()]) {
    if (!knowledgeSlots.some((s) => s.id === id)) await forget(id);
  }

  // Older formats first: which of their vectors enter the search is decided over all of them
  const older: { slot: KnowledgeSlotExt; textKey: string; facts: Facts; read?: Read }[] = [];
  const packages = new Map<string, string>();
  const lost = new Map<string, () => void>();
  for (const slot of [...knowledgeSlots]) {
    try {
      if (!fs.existsSync(slot.filePath)) {
        lost.set(slot.id, () => { slot.compat = { state: 'unreadable', reason: 'missing' }; });
      } else if (isPackagePath(slot.filePath)) {
        const dir = packageDirOf(slot.filePath);
        // WHY the stamp is taken before the read: a file written during the read then differs and is read again
        packages.set(slot.id, `${dir}|${await packageStamp(dir)}`);
      } else if (slot.filePath.endsWith('.venc') && (!getVault() || !slot.vencPassword)) {
        console.warn(`[App] ${slot.name}: no password, or the vault is not ready`);
        lost.set(slot.id, () => { slot.compat = { state: 'unreadable', reason: 'locked' }; });
      } else {
        const textKey = await stampOfSlot(slot);
        const held = loaded.get(slot.id);
        if (held?.facts && held.textKey === textKey) older.push({ slot, textKey, facts: held.facts });
        else {
          const read = await readSlot(slot);
          if (read.profileId) slotVectorProfile.set(slot.id, read.profileId);
          else slotVectorProfile.delete(slot.id);
          older.push({ slot, textKey, facts: read.facts, read });
        }
      }
    } catch (err) {
      lost.set(slot.id, () => unreadable(slot, err));
    }
  }

  const decision = decideSlots(
    older.map(({ facts }) => ({ header: facts.header, dimension: facts.dimension, innerMismatch: facts.innerMismatch })),
    _activeModel,
    _allowTruncation
  );

  // WHY in the order of the list: equal results keep that order
  for (const slot of [...knowledgeSlots]) {
    try {
      const drop = lost.get(slot.id);
      if (drop) {
        delete slot.lexiconId;
        delete slot.sourceNames;
        drop();
        await forget(slot.id);
        continue;
      }
      const textKey = packages.get(slot.id);
      if (textKey !== undefined) {
        let held = loaded.get(slot.id);
        if (held?.textKey !== textKey || !held.package) {
          const dir = packageDirOf(slot.filePath);
          const pkg = await searchHost.request('load-package', { slotId: slot.id, name: slot.name, dir, from: from.get(dir) });
          held = { textKey, count: pkg.count, package: pkg };
          loaded.set(slot.id, held);
        }
        applyPackage(slot, held.package!);
        continue;
      }
      const at = older.findIndex((o) => o.slot === slot);
      if (at < 0) continue;
      const entry = older[at];
      const verdict = decision.verdicts[at];
      const vectorKey = `${_activeModel?.id ?? ''}|${verdict.inIndex}|${verdict.cutTo ?? ''}`;
      const held = loaded.get(slot.id);
      const sendAll = held?.textKey !== entry.textKey;
      if (sendAll || held.vectorKey !== vectorKey) {
        const { items } = entry.read ?? (await readSlot(slot));
        const plain = plainItems(items);
        const vectors = verdict.inIndex ? plainVectors(plain, items, verdict.cutTo) : null;
        if (sendAll) await searchHost.request('load-items', { slotId: slot.id, name: slot.name, items: plain, sourceNames: entry.facts.identity.sourceNames ?? {}, vectors });
        else await searchHost.request('set-vectors', { slotId: slot.id, vectors });
        loaded.set(slot.id, { textKey: entry.textKey, vectorKey, count: entry.facts.count, facts: entry.facts });
      }
      const { header, dimension, identity, count } = entry.facts;
      delete slot.lexiconId;
      delete slot.sourceNames;
      Object.assign(slot, identity);
      slot.itemCount = count;
      slot.compat = { ...verdict.compat, kbModel: header.model || header.spaceId, kbDimension: dimension, ...activeSpec() };
      slot.version = { knowledgeVersion: header.knowledgeVersion, generatorVersion: header.generatorVersion };
      if (!verdict.inIndex) console.warn(`[App] ${slot.name} left out of the vector search (${verdict.compat.reason})`);
    } catch (err) {
      // WHY no state change when the process stopped: the restart loads the slot again
      if (err instanceof SearchProcessGone) return getKnowledgeCount();
      unreadable(slot, err);
      // WHY removed there too: the process may still hold what was loaded before, and that must not stay searchable
      await forget(slot.id);
    }
  }
  return getKnowledgeCount();
}

// WHY one chain: two loads at once would send the same dictionary twice
let reloads: Promise<unknown> = Promise.resolve();

/** `from`: for a package that was copied in this action, its source folder by the new one. Returns the concept count */
export function reloadCombinedKnowledgeIndex(from: Map<string, string> = new Map()): Promise<number> {
  const result = reloads.then(() => reload(from));
  reloads = result.catch((err) => console.error('[App] Failed to load the dictionaries:', err));
  return result;
}

/** What the search process needs of the selected model; null for one the registry does not describe */
function modelSpec(): ModelSpec | null {
  const entry = _activeModel && REGISTRY.models.find((m) => m.id === _activeModel!.id);
  if (!entry) return null;
  return {
    id: entry.id,
    modelFolder: getModelFolderState().path,
    ...(entry.revision ? { revision: entry.revision } : {}),
    spaceId: entry.spaceId ?? entry.id,
    dimensions: _activeModel!.dimensions,
    maxTokens: entry.maxTokens,
    prefixes: entry.prefixes ?? { query: '', passage: '' }
  };
}

let modelCalls = 0;
let latestModel: Promise<{ model: ModelState; error?: string }> = Promise.resolve({ model: 'failed' });

// The newest call whose package states were taken over
let packagesCall = 0;

/** Loads the selected model into the search process, then brings the dictionaries to it. A newer call replaces this one */
export function applyEmbeddingModel(): Promise<{ model: ModelState; error?: string }> {
  const call = ++modelCalls;
  const run = async (): Promise<{ model: ModelState; error?: string }> => {
    try {
      const reply = await searchHost.request('set-model', { model: modelSpec() });
      // WHY also of a replaced call: the process sends the states only once, with the call that changed the model.
      // WHY counted: the state of an older model never goes over that of a newer one
      const states = Object.entries(reply.packages) as [string, PackageVectors][];
      const takes = states.length > 0 && call > packagesCall;
      if (takes) {
        packagesCall = call;
        for (const [id, vectors] of states) {
          const held = loaded.get(id);
          if (held?.package) held.package = { ...held.package, vectors };
        }
      }
      if (takes || call === modelCalls) await reloadCombinedKnowledgeIndex();
      if (call !== modelCalls) return latestModel;
      return { model: reply.model, ...(reply.error ? { error: reply.error } : {}) };
    } catch (err: any) {
      // WHY: a newer call exists (the restart of the process makes one), and its answer is the one that counts
      if (call !== modelCalls) return latestModel;
      console.warn(`[App] The embedding model was not loaded: ${err?.message || err}`);
      return { model: 'failed', error: String(err?.message || err) };
    }
  };
  latestModel = run();
  return latestModel;
}

/** After the search process was started again it holds nothing: send the model and the dictionaries again */
export async function reloadAfterRestart(): Promise<void> {
  loaded.clear();
  await (_activeModel ? applyEmbeddingModel() : reloadCombinedKnowledgeIndex());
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

/** Empties the list; the next reload removes the dictionaries from the search process */
export function clearKnowledgeSlots() {
  knowledgeSlots.length = 0;
}
