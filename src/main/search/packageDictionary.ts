// A v4 package in the search process: its word index (in the search core), the display fields of one concept, and
// its vectors (in engine-v4).
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { isObject, objs, openV4Package, readGroundSources, readOptionalJson, str, type V4Content } from '../engine/v4Package';
import { REGISTRY } from '../../shared/embeddingCatalog';
import type { SearchItem } from '../../shared/search';
import type { Engine, SpaceInfo } from './engineV4';
import type { ModelSpec, PackageVectors } from './protocol';
import type { RowMix, SearchCore } from './searchCore';

export type DisplayFields = Pick<SearchItem, 'name' | 'reading' | 'definition' | 'synonyms' | 'code' | 'category' | 'partOfSpeech' | 'examples' | 'relations' | 'proposedRelations' | 'provenance'>;

export interface PackageDictionary {
  dir: string;
  /** The vector row that stands for a concept, and back. WHY: a row may name a word of the concept, not the concept */
  rowOf(conceptId: string): string;
  /** WHY all: a row that names an entry or a sense can stand for several concepts */
  conceptsOf(row: string): string[];
  /** By concept id; null for an unknown one */
  fields(id: string): DisplayFields | null;
  /** Streams ground.jsonl when the manifest names several sources; until then a concept has no source */
  loadSources(): Promise<void>;
}

// WHY the top bit: one number then holds the relation type and whether the link is only proposed
const PROPOSED = 0x8000;

/** The refs of all vector rows of the package */
export async function readRowRefs(dir: string): Promise<Set<string>> {
  const refs = new Set<string>();
  for (const name of (await fsPromises.readdir(dir)).filter((n) => n.endsWith('.vec.json'))) {
    for (const row of objs((await readOptionalJson(dir, name))?.rows)) refs.add(str(row.ref));
  }
  return refs;
}

/** The display tables: plain data and strings, nothing of the parsed JSON */
function buildTables(content: V4Content, lex: ReturnType<SearchCore['add']>, rows: ReadonlySet<string>) {
  const rowOfConcept = new Map<string, string>();
  const conceptsOfRow = new Map<string, string[]>();
  const { language } = content;
  const count = lex.items.length;

  const entryOfSense = new Map<string, any>();
  const entries = new Map<string, any>();
  const synsets = new Map<string, any>();
  const sensesOf = new Map<string, any[]>();
  for (const graph of content.lexicons) {
    for (const s of graph.synset ?? []) synsets.set(s['@id'], s);
    for (const e of (graph.entry ?? []) as any[]) {
      entries.set(e['@id'], e);
      for (const s of e.sense ?? []) {
        entryOfSense.set(s['@id'], e);
        const list = sensesOf.get(s.synsetRef);
        if (list) list.push(s);
        else sensesOf.set(s.synsetRef, [s]);
      }
    }
  }
  const writtenForm = (entry: any): string => str(entry?.lemma?.writtenForm);
  const nameOf = (to: unknown): string => {
    if (isObject(to)) return [to.value, to.unit].join(' ');
    const id = str(to);
    const item = synsets.has(id) ? lex.itemOf.get(id) : undefined;
    // An id outside this package (an ILI or another lexicon) is shown as it is
    return (item !== undefined ? lex.items[item].names[0] : writtenForm(entries.get(id) ?? entryOfSense.get(id))) || id;
  };
  const edges = new Map<string, any[]>();
  for (const e of content.edges) {
    const list = edges.get(e.from);
    if (list) list.push(e);
    else edges.set(e.from, [e]);
  }

  const readings = new Map<number, string>();
  const definitions = new Map<number, string>();
  const parts: string[] = new Array(count).fill('');
  const types: string[] = [];
  const typeOf = new Map<string, number>();
  const start = new Int32Array(count + 1);
  const linkType: number[] = [];
  const linkName: string[] = [];
  // WHY only with several sources: with one there is nothing to look up, and the ids need memory
  const conceptOfId = content.sources.length > 1 ? new Map<string, { item: number; rank: number }>() : null;

  for (let i = 0; i < count; i++) {
    start[i] = linkType.length;
    const id = lex.items[i].id;
    const synset = synsets.get(id);
    // WHY members first: their order is the synset's own, and its first one names the main entry
    const members: string[] = synset?.members ?? [];
    const all = sensesOf.get(id) ?? [];
    const senses = members.length ? [...new Set([...members.map((m) => all.find((s) => s['@id'] === m)).filter(Boolean), ...all])] : all;
    const main = entryOfSense.get(senses[0]?.['@id']);
    const defs: any[] = synset?.definition ?? [];
    const def = str((defs.find((d) => !d.language || d.language === language) ?? defs[0])?.gloss);
    if (def !== lex.items[i].definition) definitions.set(i, def);
    const reading = str((main?.lemma?.pronunciation ?? []).find((p: any) => p.notation === 'kana')?.value);
    if (reading) readings.set(i, reading);
    const pos = str(synset?.partOfSpeech) || str(main?.partOfSpeech);
    if (pos && pos !== 'unknown') parts[i] = pos;

    // The synset first, then each sense with its entry: the order in which edges and sources are looked for
    const ids = [id, ...senses.flatMap((s) => [entryOfSense.get(s['@id'])['@id'], s['@id']])];
    // The synset's own row first, else the first row of one of its words
    if (rows.size && !rows.has(id)) {
      const row = ids.find((x) => rows.has(x));
      if (row) {
        rowOfConcept.set(id, row);
        const sharing = conceptsOfRow.get(row);
        if (sharing) sharing.push(id);
        else conceptsOfRow.set(row, [id]);
      }
    }
    if (conceptOfId) ids.forEach((x, rank) => { if (!conceptOfId.has(x)) conceptOfId.set(x, { item: i, rank }); });

    // WHY sense relations too: antonym, derivation and the like stand on a word's sense, not on its synset
    const own = [...(synset?.relations ?? []), ...senses.flatMap((s) => s.relations ?? []), ...ids.flatMap((x) => edges.get(x) ?? []).map((e) => ({ ...e, target: e.to }))];
    const seen = new Set<string>();
    for (const r of own) {
      // A rejected relation is not a relation; a proposed one stays marked
      if (!str(r.relType) || r.status === 'rejected') continue;
      let type = typeOf.get(r.relType);
      if (type === undefined) typeOf.set(r.relType, (type = types.push(r.relType) - 1));
      const code = r.status === 'proposed' ? type | PROPOSED : type;
      const name = nameOf(r.target);
      const key = `${code} ${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      linkType.push(code);
      linkName.push(name);
    }
  }
  start[count] = linkType.length;

  return {
    items: lex.items,
    itemOf: lex.itemOf,
    rowOfConcept,
    conceptsOfRow,
    readings,
    definitions,
    parts,
    types,
    start,
    codes: Uint16Array.from(linkType),
    linkName,
    conceptOfId,
    onlySource: content.sources.length === 1 ? content.sources[0].id : null
  };
}

/**
 * Puts the package into the core under `slotId`. The parsed JSON is not kept: only the small tables are.
 * WHY two functions: closures share the variables of the function they are made in, so those that live on must be
 * made where the parsed JSON is not in reach
 */
export function indexPackage(content: V4Content, core: SearchCore, slotId: string, rows: ReadonlySet<string> = new Set()): PackageDictionary {
  return dictionaryOf(content.dir, buildTables(content, core.add(slotId, content), rows));
}

function dictionaryOf(dir: string, tables: ReturnType<typeof buildTables>): PackageDictionary {
  const { items, itemOf, rowOfConcept, conceptsOfRow, readings, definitions, parts, types, start, codes, linkName, conceptOfId, onlySource } = tables;
  const sources = new Map<number, string>();

  return {
    dir,
    rowOf: (id) => rowOfConcept.get(id) ?? id,
    conceptsOf: (row) => conceptsOfRow.get(row) ?? [row],
    fields(id) {
      const i = itemOf.get(id);
      if (i === undefined) return null;
      const item = items[i];
      const name = item.names[0] ?? id;
      const relations: Record<string, string[]> = {};
      const proposedRelations: Record<string, string[]> = {};
      for (let k = start[i]; k < start[i + 1]; k++) {
        const into = codes[k] & PROPOSED ? proposedRelations : relations;
        (into[types[codes[k] & ~PROPOSED]] ||= []).push(linkName[k]);
      }
      const examples = item.examples.filter(Boolean);
      const sourceId = onlySource ?? sources.get(i);
      return {
        name,
        reading: readings.get(i) ?? '',
        definition: definitions.get(i) ?? item.definition,
        synonyms: [...new Set(item.names)].filter((w) => w && w !== name),
        code: '',
        category: '',
        ...(parts[i] ? { partOfSpeech: parts[i] } : {}),
        ...(examples.length ? { examples } : {}),
        ...(Object.keys(relations).length ? { relations } : {}),
        ...(Object.keys(proposedRelations).length ? { proposedRelations } : {}),
        ...(sourceId ? { provenance: { sourceId } } : {})
      };
    },
    async loadSources() {
      if (!conceptOfId) return;
      const found = await readGroundSources(dir, conceptOfId);
      const rank = new Map<number, number>();
      for (const [x, sourceId] of found) {
        const at = conceptOfId.get(x)!;
        // WHY the lowest rank: a source given for the concept itself beats one of a member word
        if (at.rank < (rank.get(at.item) ?? Infinity)) {
          rank.set(at.item, at.rank);
          sources.set(at.item, sourceId);
        }
      }
      conceptOfId.clear();
    }
  };
}

export { openV4Package };

/**
 * The mix of concepts as a mix of their vector rows. WHY: several concepts can share a row, and mixRows takes each row once.
 * WHY the mean: the entries of a shared row are those of its concepts in equal parts, a concept without links counting
 * as the row itself, so that no concept decides alone what the row means
 */
export function mixByRow(mix: RowMix, rowOf: (id: string) => string): RowMix {
  const ofRow = new Map<string, number>();
  const sharing: number[][] = [];
  const at = mix.refs.map((id, i) => {
    const ref = rowOf(id);
    let row = ofRow.get(ref);
    if (row === undefined) ofRow.set(ref, (row = sharing.push([]) - 1));
    sharing[row].push(i);
    return row;
  });
  const refs = [...ofRow.keys()];
  // WHY as it is: packages with rows by synset share none
  if (refs.length === mix.refs.length) return { ...mix, refs };

  const start = new Uint32Array(refs.length + 1);
  const to: number[] = [];
  const weight: number[] = [];
  sharing.forEach((concepts, row) => {
    // WHY no entries without any link: the row then stays as it is
    if (concepts.some((i) => mix.start[i] < mix.start[i + 1])) {
      for (const i of concepts) {
        if (mix.start[i] === mix.start[i + 1]) {
          to.push(row);
          weight.push(1 / concepts.length);
        }
        for (let k = mix.start[i]; k < mix.start[i + 1]; k++) {
          to.push(at[mix.to[k]]);
          weight.push(mix.weight[k] / concepts.length);
        }
      }
    }
    start[row + 1] = to.length;
  });
  return { refs, start, to: Uint32Array.from(to), weight: Float32Array.from(weight) };
}

/**
 * The space the selected model can be compared with: a known model (by id or original id), the same revision and
 * dimensions, stored as float32; the default template first. WHY builds of one model share a space: the vectors may
 * come from any of them, at that build's recorded revision.
 */
export function chooseSpace(spaces: SpaceInfo[], model: ModelSpec): { space: SpaceInfo | null; mismatch?: { model: string; dimension: number } } {
  const usable: { space: SpaceInfo; spaceId: string }[] = [];
  let mismatch: { model: string; dimension: number } | undefined;
  for (const space of spaces) {
    const made = space.model.id;
    const known = REGISTRY.models.filter((m) => m.id === made || m.hfId === made);
    const match = known.find((m) => (m.spaceId ?? m.id) === model.spaceId && Boolean(m.revision) && m.revision === space.model.revision);
    if (match && space.storageDtype === 'float32' && space.dimensions === model.dimensions) usable.push({ space, spaceId: match.spaceId ?? match.id });
    else mismatch ??= { model: known[0]?.id ?? made, dimension: space.dimensions || 0 };
  }
  // WHY the default template first: its space carries the model's own space id, a variant has a suffix
  usable.sort((a, b) => Number(b.space.space === b.spaceId) - Number(a.space.space === a.spaceId));
  return { space: usable[0]?.space ?? null, ...(mismatch ? { mismatch } : {}) };
}

/** Loads the chosen space of a package into an engine of its own, so an engine never holds two spaces */
export async function loadPackageVectors(dir: string, model: ModelSpec | null, createEngine: (() => Engine) | null): Promise<{ vectors: PackageVectors; engine?: Engine; space?: SpaceInfo }> {
  if (!createEngine) return { vectors: { state: 'failed' } };
  try {
    const engine = createEngine();
    await engine.openPackage(dir);
    const spaces = await engine.spaces(dir);
    if (!spaces.length) return { vectors: { state: 'none' } };
    if (!model) return { vectors: { state: 'unchecked' } };
    const { space, mismatch } = chooseSpace(spaces, model);
    if (!space) return { vectors: { state: 'mismatch', ...mismatch! } };
    await engine.loadVectors(dir, space.space);
    return { engine, space, vectors: { state: 'loaded', spaceId: space.space, model: model.id, dimension: space.dimensions } };
  } catch (err: any) {
    console.warn(`[Search] ${path.basename(dir)}: its vectors are not used (${err?.code ?? ''} ${err?.message || err})`);
    return { vectors: { state: 'failed' } };
  }
}
