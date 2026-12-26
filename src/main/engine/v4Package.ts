/**
 * The one place that reads and checks a v4 dictionary package (a folder written by Studio). Shapes:
 * vect-or-generate/schemas/v4. Node fs only: the main process and the search process both use it.
 * Read here: manifest.json, the lexicon files, graph.json, ground.jsonl, intent.json and NOTICE.md.
 * The vectors are read by engine-v4. Not read: map.json and <id>.decomp.json (nothing on screen uses them yet).
 */
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import type { GraphEdge, WnLexicon } from '../search/searchCore';

export type V4ErrorCode = 'error_v4_marker' | 'error_v4_missing' | 'error_v4_path' | 'error_v4_broken';

/** Why a package is refused; the code is a key of the locale files */
export class V4PackageError extends Error {
  readonly errorParams: { file: string; detail: string };
  constructor(readonly errorCode: V4ErrorCode, dir: string, detail: string) {
    super(`${path.basename(dir)}: ${errorCode} (${detail})`);
    this.errorParams = { file: path.basename(dir), detail };
  }
}

export interface V4Source {
  id: string;
  label?: string;
  license?: string;
  url?: string;
  citation?: string;
  publisher?: string;
  creator?: string;
  /** Version of the data the package was made from, not of the package */
  version?: string;
}

export interface V4Info {
  header: Record<string, any>;
  sources: V4Source[];
  /** The text of NOTICE.md, when the package has one */
  notice?: string;
}

/** A package as parsed; kept only until it is indexed */
export interface V4Content {
  dir: string;
  lexicons: WnLexicon[];
  /** The language of the first lexicon that states one */
  language: string;
  /** Rows of graph.json that start at a known id */
  edges: (GraphEdge & { status?: string })[];
  lexiconId: string;
  sources: V4Source[];
  knowledgeVersion?: string;
  layerWeights?: Record<string, number>;
  /** Synsets with at least one word */
  count: number;
}

const MANIFEST = 'manifest.json';
// WHY bounded: the text goes to the window as one string; 256 KB holds a long attribution list
const NOTICE_MAX_BYTES = 256 * 1024;
// WHY these keys: the display fields of manifest sources[].meta that attribution licences ask for, and the version of the data
const SOURCE_KEYS = ['label', 'license', 'url', 'citation', 'publisher', 'creator', 'version'] as const;
export const isObject = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
export const objs = (x: unknown): any[] => (Array.isArray(x) ? x.filter(isObject) : []);
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** True for a package folder or its manifest.json */
export function isPackagePath(p: string): boolean {
  if (path.basename(p).toLowerCase() === MANIFEST) return true;
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** The folder of a package given as folder or manifest.json; any other path is returned as it is */
export function packageDirOf(p: string): string {
  return path.basename(p).toLowerCase() === MANIFEST ? path.dirname(p) : p;
}

/** Name, size and time of every file of a package; equal stamps mean a read can be reused */
export async function packageStamp(dir: string): Promise<string> {
  const out: string[] = [];
  const walk = async (folder: string, prefix: string): Promise<void> => {
    const entries = await fsPromises.readdir(path.join(dir, folder), { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = path.join(folder, entry.name);
      // WHY links are not walked: isDirectory() is false for them, so a link cycle cannot loop here
      if (entry.isDirectory()) await walk(rel, rel);
      else {
        const s = await fsPromises.stat(path.join(dir, rel)).catch(() => null);
        out.push(`${rel}:${s?.size}:${s?.mtimeMs}`);
      }
    }
  };
  await walk('', '');
  return out.join('\n');
}

/**
 * The real path of a file of the package, or null when it is not there. A name that leaves the folder (absolute, "..",
 * a drive or stream colon, or a link pointing out) refuses the whole package.
 */
export async function insidePath(dir: string, name: string): Promise<string | null> {
  if (!name || path.isAbsolute(name) || name.includes(':') || name.split(/[\\/]/).includes('..')) {
    throw new V4PackageError('error_v4_path', dir, name);
  }
  let real: string;
  try {
    real = await fsPromises.realpath(path.join(dir, name));
  } catch {
    return null;
  }
  const rel = path.relative(await fsPromises.realpath(dir), real);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new V4PackageError('error_v4_path', dir, name);
  return real;
}

async function readRequiredJson(dir: string, name: string): Promise<any> {
  const file = await insidePath(dir, name);
  if (!file) throw new V4PackageError('error_v4_missing', dir, name);
  try {
    return JSON.parse(await fsPromises.readFile(file, 'utf-8'));
  } catch {
    throw new V4PackageError('error_v4_missing', dir, name);
  }
}

/** An optional file: absent gives null; unreadable gives null with a warning, and its feature is off */
export async function readOptionalJson(dir: string, name: string): Promise<any | null> {
  const file = await insidePath(dir, name);
  if (!file) return null;
  try {
    return JSON.parse(await fsPromises.readFile(file, 'utf-8'));
  } catch (err: any) {
    console.warn(`[App] ${path.basename(dir)}: ${name} cannot be read and is ignored (${err?.message || err})`);
    return null;
  }
}

async function readManifest(dir: string): Promise<any> {
  const manifest = await readRequiredJson(dir, MANIFEST);
  // WHY the marker first: an unknown format must be refused with its reason, never loaded as an empty dictionary
  if (manifest?.format !== 'vect-dictionary' || !/^4\.\d+$/.test(str(manifest?.formatVersion))) {
    throw new V4PackageError('error_v4_marker', dir, `format: ${manifest?.format ?? '-'}, formatVersion: ${manifest?.formatVersion ?? '-'}`);
  }
  if (!str(manifest.package?.['@id']) || objs(manifest.lexicons).length === 0 || objs(manifest.lexicons).some((l) => !str(l.file))) {
    throw new V4PackageError('error_v4_broken', dir, MANIFEST);
  }
  return manifest;
}

function sourcesOf(manifest: any): V4Info['sources'] {
  return objs(manifest.sources).filter((s) => str(s.id)).map((s) => {
    const source: V4Source = { id: s.id };
    for (const key of SOURCE_KEYS) if (str(s.meta?.[key])) source[key] = s.meta[key];
    return source;
  });
}

/** NOTICE.md as plain text, cut at the size bound; undefined when absent or unreadable */
async function readNotice(dir: string): Promise<string | undefined> {
  const file = await insidePath(dir, 'NOTICE.md');
  if (!file) return undefined;
  try {
    const handle = await fsPromises.open(file, 'r');
    try {
      const { size } = await handle.stat();
      const buf = Buffer.alloc(Math.min(size, NOTICE_MAX_BYTES));
      const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
      // stream: a character split by the cut is left out instead of shown broken
      const text = new TextDecoder().decode(buf.subarray(0, bytesRead), { stream: true }).trim();
      // WHY a mark at the cut: a shortened notice must not look complete
      return (size > NOTICE_MAX_BYTES ? `${text}\n…` : text) || undefined;
    } finally {
      await handle.close();
    }
  } catch (err: any) {
    console.warn(`[App] ${path.basename(dir)}: NOTICE.md cannot be read and is not shown (${err?.message || err})`);
    return undefined;
  }
}

async function readLayerWeights(dir: string): Promise<Record<string, number> | undefined> {
  const intent = await readOptionalJson(dir, 'intent.json');
  return isObject(intent?.layerWeights) ? (intent.layerWeights as Record<string, number>) : undefined;
}

/** What the information panel shows; reads the manifest, intent.json and NOTICE.md only, so it stays quick for a large package */
export async function readV4Info(target: string): Promise<V4Info> {
  const dir = packageDirOf(target);
  const manifest = await readManifest(dir);
  const layerWeights = await readLayerWeights(dir);
  const notice = await readNotice(dir);
  const pkg = manifest.package;
  return {
    header: {
      format: manifest.format,
      formatVersion: manifest.formatVersion,
      domain: pkg.subject ?? null,
      '@id': pkg['@id'],
      label: pkg.label ?? null,
      version: pkg.version ?? null,
      license: pkg.license ?? null,
      distribution: manifest.distribution ?? null,
      ...(layerWeights ? { layerWeights } : {})
    },
    sources: sourcesOf(manifest),
    ...(notice ? { notice } : {})
  };
}

/** An element of @graph with only objects in its lists. WHY: the word index takes the shapes as given */
function cleanGraph(g: Record<string, any>): WnLexicon {
  const list = (x: unknown): any[] => (Array.isArray(x) ? x : []);
  return {
    language: str(g.language),
    synset: objs(g.synset).map((s) => ({
      ...s,
      definition: objs(s.definition),
      example: list(s.example),
      members: list(s.members),
      relations: objs(s.relations)
    })) as WnLexicon['synset'],
    entry: objs(g.entry).map((e) => ({
      ...e,
      lemma: isObject(e.lemma) ? { ...e.lemma, pronunciation: objs(e.lemma.pronunciation) } : undefined,
      form: objs(e.form),
      sense: objs(e.sense).map((s) => ({ ...s, relations: objs(s.relations) }))
    })) as WnLexicon['entry']
  };
}

/** The lexicon files, one after the other; every synsetRef and member must resolve */
async function readLexicons(dir: string, manifest: any): Promise<{ lexicons: WnLexicon[]; ids: Set<string>; count: number }> {
  const lexicons: WnLexicon[] = [];
  const synsets = new Map<string, unknown[]>();
  const entries = new Set<string>();
  const senses = new Set<string>();
  const refs: string[] = [];
  for (const l of objs(manifest.lexicons)) {
    const core = await readRequiredJson(dir, l.file);
    const graphs = objs(core?.['@graph']);
    if (graphs.length === 0) throw new V4PackageError('error_v4_broken', dir, l.file);
    for (const graph of graphs.map(cleanGraph)) {
      lexicons.push(graph);
      for (const e of graph.entry ?? []) {
        entries.add((e as any)['@id']);
        for (const s of e.sense ?? []) {
          senses.add(s['@id']);
          refs.push(s.synsetRef);
        }
      }
      for (const s of graph.synset ?? []) synsets.set(s['@id'], s.members ?? []);
    }
  }
  const used = new Set<string>();
  for (const ref of refs) {
    if (!synsets.has(ref)) throw new V4PackageError('error_v4_broken', dir, `synsetRef ${ref}`);
    used.add(ref);
  }
  for (const [id, members] of synsets) {
    const unknown = members.find((m) => !senses.has(m as string));
    if (unknown) throw new V4PackageError('error_v4_broken', dir, `member ${unknown} of ${id}`);
  }
  return { lexicons, ids: new Set([...synsets.keys(), ...senses, ...entries]), count: used.size };
}

/** The source of each wanted id: ground.jsonl is streamed line by line, its text is never kept */
export async function readGroundSources(dir: string, wanted: { has(id: string): boolean }): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const file = await insidePath(dir, 'ground.jsonl');
  if (!file) return found;
  let bad = 0;
  const lines = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf-8' }), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      for (const t of objs(row.targets)) {
        if (str(row.sourceId) && wanted.has(t.id) && !found.has(t.id)) found.set(t.id, row.sourceId);
      }
    } catch {
      bad++;
    }
  }
  if (bad) console.warn(`[App] ${path.basename(dir)}: ${bad} unreadable line(s) of ground.jsonl were skipped`);
  return found;
}

/** Reads and checks a package folder (or its manifest.json). Throws V4PackageError with the reason when it is refused */
export async function openV4Package(target: string): Promise<V4Content> {
  const dir = packageDirOf(target);
  const manifest = await readManifest(dir);
  const { lexicons, ids, count } = await readLexicons(dir, manifest);
  const graph = await readOptionalJson(dir, 'graph.json');
  const all = objs(graph?.edges);
  const edges = all.filter((e) => ids.has(e.from)) as V4Content['edges'];
  if (edges.length < all.length) console.warn(`[App] ${path.basename(dir)}: ${all.length - edges.length} edge(s) of graph.json start at an unknown id and were dropped`);
  const layerWeights = await readLayerWeights(dir);
  return {
    dir,
    lexicons,
    language: lexicons.find((l) => l.language)?.language ?? '',
    edges,
    // One slot per package, so the per-dictionary settings hang on the package id
    lexiconId: manifest.package['@id'],
    sources: sourcesOf(manifest),
    ...(str(manifest.package.version) ? { knowledgeVersion: manifest.package.version } : {}),
    ...(layerWeights ? { layerWeights } : {}),
    count
  };
}
