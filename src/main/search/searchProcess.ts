// The search process: one copy of every dictionary (word index, vectors, model) that answers one question,
// "what does this selection mean, and what is close to it?". Runs as a utility process and must not import electron.
import fs from 'node:fs';
import path from 'node:path';
import { packageStamp } from '../engine/v4Package';
import { truncateAndNormalize } from '../../shared/embeddingSpace';
import type { SearchAnswer, SearchItem, SearchRequest } from '../../shared/search';
import { SearchCore, type Layer, type ModelScale, type Prepared, type Result, type Similarities } from './searchCore';
import { float16ToFloat32, isModelDownloaded, loadEmbedder, type Embedder } from './embedder';
import { loadEngineV4, type Engine, type EngineFactory, type Fingerprint, type SpaceInfo } from './engineV4';
import { indexPackage, loadPackageVectors, mixByRow, openV4Package, readRowRefs, type DisplayFields, type PackageDictionary } from './packageDictionary';
import type { InitMessage, ModelSpec, ModelState, PackageVectors, PlainItem, PlainVectors, ReplyMessage, RequestMessage, Requests, RequestType } from './protocol';

// WHY 200: the engine is asked for the hits the user sees and for those the words take away
const MAX_TOP_K = 200;
// WHY one name: a space built from memory is the only one of its engine
const MEMORY_SPACE = 'mem';

export interface RankingModel extends ModelScale {
  queryMatrix?: string;
}

export interface ServiceDeps {
  createEngine: EngineFactory | null;
  loadEmbedder: (model: ModelSpec, queryMatrix: Float32Array | null) => Promise<Embedder>;
  isDownloaded: (model: ModelSpec) => boolean;
  partOfSpeechModel?: Uint8Array;
  ranking?: Record<string, RankingModel>;
  /** Where the query matrix files are */
  resourcesDir?: string;
}

interface Dictionary {
  name: string;
  sourceNames: Record<string, string>;
  layerWeights: Partial<Record<Layer, number>>;
  fields: (id: string) => DisplayFields | null;
  package?: PackageDictionary;
  /** At most one loaded space */
  vectors?: { engine: Engine; space: string; dimensions: number; fingerprint: Fingerprint };
}

const plainFields = (item: PlainItem): DisplayFields => ({
  name: item.name,
  reading: item.reading ?? '',
  definition: item.definition ?? '',
  synonyms: item.synonyms ?? [],
  code: item.code ?? '',
  category: item.category ?? '',
  ...(item.partOfSpeech ? { partOfSpeech: item.partOfSpeech } : {}),
  ...(item.examples?.length ? { examples: item.examples } : {}),
  ...(item.relations ? { relations: item.relations } : {}),
  ...(item.proposedRelations ? { proposedRelations: item.proposedRelations } : {}),
  ...(item.provenance ? { provenance: item.provenance } : {})
});

/** What a query of this space must have been made with, from the record of the space itself: another build of the model has its own revision */
function loadedSpace(engine: Engine, space: SpaceInfo): NonNullable<Dictionary['vectors']> {
  const { revision } = space.model;
  const { pooling, normalize, metric, dimensions } = space;
  return { engine, space: space.space, dimensions, fingerprint: { revision, pooling, normalize, metric, prefix: space.roles.query, dim: dimensions, dtype: 'q8' } };
}

/** WHY apart: a closure made beside the parsed package would keep it */
function readSourcesLater(pkg: PackageDictionary, name: string): void {
  void pkg.loadSources().catch((err) => console.warn(`[Search] ${name}: sources were not read (${err?.message || err})`));
}

export function createSearchService(deps: ServiceDeps) {
  const core = new SearchCore({ partOfSpeechModel: deps.partOfSpeechModel });
  const dictionaries = new Map<string, Dictionary>();
  /** Parsed packages between their check and their load, by folder */
  const checked = new Map<string, { stamp: string; content: Awaited<ReturnType<typeof openV4Package>> }>();
  let model: ModelSpec | null = null;
  let embedder: Embedder | null = null;
  let embedderKey = '';
  let modelCall = 0;
  let newestSearch = 0;
  /** WHY one chain: a load, a removal and a model change of the same dictionary must not run into each other */
  let changes: Promise<unknown> = Promise.resolve();
  const logged = new Set<string>();

  const change = <T>(run: () => Promise<T>): Promise<T> => {
    const result = changes.then(run, run);
    changes = result.catch(() => {});
    return result;
  };
  const logOnce = (what: string, err: any): void => {
    const cause = `${what}: ${err?.code ?? ''} ${err?.message || err}`;
    if (logged.has(cause)) return;
    logged.add(cause);
    console.warn(`[Search] searching without vectors, ${cause}`);
  };

  async function parsed(dir: string, from: string) {
    const held = checked.get(from);
    if (held && held.stamp === (await packageStamp(dir))) {
      checked.delete(from);
      return { ...held.content, dir };
    }
    return openV4Package(dir);
  }

  async function memorySpace(vectors: PlainVectors | null): Promise<Dictionary['vectors']> {
    if (!vectors || !vectors.refs.length || !deps.createEngine) return undefined;
    try {
      const engine = deps.createEngine();
      const space: SpaceInfo = {
        space: MEMORY_SPACE, model: { id: model?.id ?? '', revision: model?.revision ?? 'unknown' }, dimensions: vectors.dimensions,
        runDtype: 'q8', storageDtype: 'float32', pooling: 'mean', normalize: true, metric: 'cosine', roles: model?.prefixes ?? { query: '', passage: '' },
        textTemplate: { id: 'name', version: '1' }
      };
      await engine.addSpace(space, vectors.refs, vectors.data);
      return loadedSpace(engine, space);
    } catch (err) {
      logOnce('vectors of a dictionary', err);
      return undefined;
    }
  }

  /** Loads the space and mixes its rows with those they are linked to; only then the vectors count as ready */
  async function setPackageVectors(slotId: string, dictionary: Dictionary): Promise<PackageVectors> {
    dictionary.vectors = undefined;
    const pkg = dictionary.package!;
    const { vectors, engine, space } = await loadPackageVectors(pkg.dir, model, deps.createEngine);
    if (!engine || !space) return vectors;
    try {
      // WHY not kept: the engine holds the mixed rows afterwards
      const mix = core.mixOf(slotId);
      if (mix && typeof engine.mixRows === 'function') {
        const { refs, ...entries } = mixByRow(mix, pkg.rowOf);
        await engine.mixRows(vectors.spaceId!, refs, entries);
      } else if (mix) logOnce('engine-v4 cannot mix rows', 'the module is older');
    } catch (err) {
      logOnce('mixing the rows of a dictionary', err);
      return { state: 'failed' };
    }
    dictionary.vectors = loadedSpace(engine, space);
    return vectors;
  }

  async function setModel(next: ModelSpec | null, call: number): Promise<Requests['set-model'][1]> {
    const none = (state: ModelState): Requests['set-model'][1] => ({ model: state, packages: {} });
    if (call !== modelCall) return none(embedder ? 'ready' : 'failed');
    const changed = JSON.stringify([next?.id, next?.revision]) !== JSON.stringify([model?.id, model?.revision]);
    model = next;
    const key = next ? `${next.id}|${next.modelFolder}` : '';
    if (key !== embedderKey) embedder = null;

    const packages: Record<string, PackageVectors> = {};
    // WHY the vectors before the model: they do not need it, so they load also while it is not downloaded
    if (changed) {
      for (const [id, d] of dictionaries) if (d.package) packages[id] = await setPackageVectors(id, d);
    }
    if (!next) return { model: 'failed', packages };
    if (embedder) return { model: 'ready', packages };
    if (!deps.isDownloaded(next)) return { model: 'not-downloaded', packages };
    try {
      const file = deps.ranking?.[next.id]?.queryMatrix;
      const matrix = file && deps.resourcesDir ? float16ToFloat32(await fs.promises.readFile(path.join(deps.resourcesDir, file))) : null;
      if (matrix && matrix.length !== next.dimensions ** 2) throw new Error(`the query matrix has ${matrix.length} values`);
      const loaded = await deps.loadEmbedder(next, matrix);
      if (call !== modelCall) return { model: 'ready', packages };
      embedder = loaded;
      embedderKey = key;
      return { model: 'ready', packages };
    } catch (err: any) {
      console.warn(`[Search] the model ${next.id} cannot be loaded: ${err?.message || err}`);
      return { model: 'failed', error: String(err?.message || err), packages };
    }
  }

  /** The query as a space of this length takes it; null when it does not fit. Only vectors of the selected model may be cut */
  function fit(query: ArrayLike<number>, dimensions: number, mayCut: boolean): Float32Array | null {
    if (query.length === dimensions) return Float32Array.from(query);
    return mayCut && query.length > dimensions ? Float32Array.from(truncateAndNormalize(query, dimensions)) : null;
  }

  const modelScale = (): ModelScale | undefined => (model ? deps.ranking?.[model.id] : undefined);

  type Found = Map<string, Similarities>;

  /** One searchSpace of every dictionary with vectors, all at the same time. Refs and hits are concept ids outside */
  async function ask(
    prepared: Prepared,
    request: SearchRequest,
    query: ArrayLike<number>,
    options: { fallback?: ArrayLike<number>; hits: boolean; refs: boolean; mayCut: boolean }
  ): Promise<{ found: Found; fitted: number }> {
    const found: Found = new Map();
    let fitted = 0;
    await Promise.all([...dictionaries].map(async ([id, d]) => {
      if (!d.vectors || !prepared.found.has(id)) return;
      const { engine, space, dimensions, fingerprint } = d.vectors;
      const vector = fit(query, dimensions, options.mayCut) ?? (options.fallback ? fit(options.fallback, dimensions, options.mayCut) : null);
      if (!vector) return;
      fitted++;
      const wanted = prepared.wanted.get(id) ?? [];
      const topK = options.hits ? Math.min(MAX_TOP_K, request.limit + wanted.length) : 0;
      const refs = options.refs ? (d.package ? wanted.map(d.package.rowOf) : wanted) : undefined;
      try {
        const [answer] = await engine.searchSpace(space, { fingerprint, vectors: [vector] }, { topK, ...(refs ? { refs } : {}) });
        found.set(id, d.package ? { ...answer, hits: answer.hits.flatMap((h) => d.package!.conceptsOf(h.ref).map((ref) => ({ ref, sim: h.sim }))) } : answer);
      } catch (err) {
        logOnce('engine', err);
      }
    }));
    return { found, fitted };
  }

  /** The rows of the likely meaning, weighted and summed; null when there is none */
  async function meaningVector(prepared: Prepared, first: Found): Promise<Float32Array | null> {
    const meaning = core.meaning(prepared, first, modelScale());
    if (!meaning) return null;
    const parts: { row: Float32Array; weight: number }[] = [];
    await Promise.all([...meaning].map(async ([id, { refs, weights }]) => {
      const d = dictionaries.get(id);
      if (!d?.vectors || typeof d.vectors.engine.rowVectors !== 'function') return;
      try {
        const rows = await d.vectors.engine.rowVectors(d.vectors.space, d.package ? refs.map(d.package.rowOf) : refs);
        rows.forEach((row, i) => {
          if (row) parts.push({ row, weight: weights[i] });
        });
      } catch (err) {
        logOnce('engine', err);
      }
    }));
    if (!parts.length) return null;
    // WHY the shortest: a dictionary with cut vectors has no values beyond its length
    const sum = new Float32Array(Math.min(...parts.map((p) => p.row.length)));
    for (const { row, weight } of parts) for (let j = 0; j < sum.length; j++) sum[j] += weight * row[j];
    return sum;
  }

  /** words: how close the named concepts are to the selection in its sentence; similar: the hits close to its meaning */
  async function similaritiesOf(
    prepared: Prepared,
    request: SearchRequest,
    superseded: () => boolean
  ): Promise<{ similarities: { words: Found; similar: Found } | null; state: SearchAnswer['vectors'] }> {
    const without = (state: SearchAnswer['vectors']) => ({ similarities: null, state });
    if (!request.useVectors) return without('off');
    // WHY before the others: without the engine no model and no dictionary would help
    if (!deps.createEngine) return without('no-engine');
    // WHY a vector made elsewhere needs no local model
    if (!request.vector && (!model || !embedder)) return without('not-ready');
    if (![...dictionaries.values()].some((d) => d.vectors)) return without('no-dictionary');
    if (!prepared.embed) return without('used');

    let query: ArrayLike<number> | undefined = request.vector;
    if (!query) {
      try {
        const { text, from, to } = prepared.embed;
        query = await embedder!.embed(text, from, to, prepared.kind === 'word' ? 'word' : 'text');
      } catch (err) {
        logOnce('model', err);
        return without('not-ready');
      }
    }
    if (superseded()) return without('used');

    const isWord = prepared.kind === 'word';
    const mayCut = !request.vector;
    const first = await ask(prepared, request, query, { hits: !isWord, refs: true, mayCut });
    if (!first.found.size) return without(first.fitted ? 'not-ready' : 'no-dictionary');
    if (superseded()) return without('used');
    let similar = first.found;
    if (isWord) {
      const meaning = await meaningVector(prepared, first.found);
      if (superseded()) return without('used');
      similar = (await ask(prepared, request, meaning ?? query, { fallback: query, hits: true, refs: false, mayCut })).found;
    }
    return { similarities: { words: first.found, similar }, state: 'used' };
  }

  function itemOf(result: Result, request: SearchRequest): SearchItem[] {
    const d = dictionaries.get(result.dictionaryId);
    const fields = d?.fields(result.id);
    if (!d || !fields || !result.word) return [];
    const sourceId = fields.provenance?.sourceId;
    return [{
      ...fields,
      slotId: result.dictionaryId,
      id: result.id,
      kind: result.kind,
      name: result.word,
      score: result.similarity,
      probability: result.probability,
      breakdown: {
        layers: result.layers,
        similarity: result.similarity,
        weight: request.dictionaries[result.dictionaryId]?.weight ?? 1,
        layerWeights: d.layerWeights,
        rankBefore: result.rankBefore,
        rankAfter: result.rank,
        margin: result.margin,
        dictionary: d.name,
        source: sourceId ? (d.sourceNames[sourceId] ?? sourceId) : null
      }
    }];
  }

  async function search(request: SearchRequest): Promise<SearchAnswer> {
    const started = performance.now();
    const call = ++newestSearch;
    const superseded = () => call !== newestSearch;
    const done = (answer: Pick<SearchAnswer, 'kind' | 'words' | 'similar' | 'vectors'>): SearchAnswer => ({
      ...answer, alerts: [], tookMs: Math.round(performance.now() - started)
    });
    const dropped = (): SearchAnswer => ({ ...done({ kind: 'none', words: [], similar: [], vectors: 'off' }), superseded: true });

    // WHY a turn of the loop first: the model runs on this thread, and waiting messages must get in before it
    await new Promise<void>((resolve) => setImmediate(resolve));
    if (superseded()) return dropped();
    const prepared = core.prepare(request);
    const { similarities, state } = await similaritiesOf(prepared, request, superseded);
    if (superseded()) return dropped();

    const own = (id: string) => request.dictionaries[id];
    const ranked = core.rank(prepared, similarities, {
      limit: request.limit,
      minSimilarity: (id) => own(id)?.minSimilarity ?? request.minSimilarity,
      perDictionaryLimit: (id) => own(id)?.limit,
      dictionaryWeight: (id) => own(id)?.weight ?? 1,
      layerWeights: (id) => dictionaries.get(id)?.layerWeights ?? {},
      model: modelScale()
    });
    return done({
      kind: prepared.kind,
      words: ranked.words.flatMap((r) => itemOf(r, request)),
      similar: ranked.similar.flatMap((r) => itemOf(r, request)),
      vectors: state
    });
  }

  const handlers: { [T in RequestType]: (payload: Requests[T][0]) => Promise<Requests[T][1]> } = {
    'check-package': ({ dir }) => change(async () => {
      const stamp = await packageStamp(dir);
      const content = await openV4Package(dir);
      checked.set(dir, { stamp, content });
      return { count: content.count };
    }),
    'load-package': ({ slotId, name, dir, from }) => change(async () => {
      const content = await parsed(dir, from ?? dir);
      const pkg = indexPackage(content, core, slotId, await readRowRefs(dir));
      const dictionary: Dictionary = {
        name,
        sourceNames: Object.fromEntries(content.sources.map((s) => [s.id, s.label ?? s.id])),
        layerWeights: (content.layerWeights ?? {}) as Partial<Record<Layer, number>>,
        fields: pkg.fields,
        package: pkg
      };
      dictionaries.set(slotId, dictionary);
      const vectors = await setPackageVectors(slotId, dictionary);
      // WHY not awaited: ground.jsonl is large, and the dictionary is usable without the sources
      readSourcesLater(pkg, name);
      return {
        count: content.count,
        lexiconId: content.lexiconId,
        sourceNames: dictionary.sourceNames,
        ...(content.knowledgeVersion ? { knowledgeVersion: content.knowledgeVersion } : {}),
        vectors
      };
    }),
    'load-items': ({ slotId, name, items, sourceNames, vectors }) => change(async () => {
      core.add(slotId, { items });
      const byId = new Map<string, PlainItem>();
      for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
      dictionaries.set(slotId, {
        name,
        sourceNames,
        layerWeights: {},
        fields: (id) => {
          const item = byId.get(id);
          return item ? plainFields(item) : null;
        },
        vectors: await memorySpace(vectors)
      });
      return { count: items.length };
    }),
    'set-vectors': ({ slotId, vectors }) => change(async () => {
      const dictionary = dictionaries.get(slotId);
      if (dictionary) dictionary.vectors = await memorySpace(vectors);
      return null;
    }),
    'drop-checked': () => change(async () => {
      checked.clear();
      return null;
    }),
    remove: ({ slotId }) => change(async () => {
      core.remove(slotId);
      dictionaries.delete(slotId);
      return null;
    }),
    'set-model': ({ model: next }) => {
      // WHY counted outside the chain: a newer call must be known while the older one still loads
      const call = ++modelCall;
      return change(() => setModel(next, call));
    },
    embed: async ({ text }) => {
      await changes;
      if (!model || !embedder) throw new Error('no embedding model is loaded');
      return { vector: Array.from(await embedder.embed(text, 0, text.length, 'passage')), modelId: model.id };
    },
    search: ({ request }) => search(request)
  };

  return {
    handle<T extends RequestType>(type: T, payload: Requests[T][0]): Promise<Requests[T][1]> {
      return handlers[type](payload);
    }
  };
}

function readIfThere(file: string): Buffer | undefined {
  try {
    return fs.readFileSync(file);
  } catch {
    console.warn(`[Search] ${path.basename(file)} is missing`);
    return undefined;
  }
}

export function serviceFor({ nativePath, resourcesDir }: InitMessage) {
  const ranking = readIfThere(path.join(resourcesDir, 'ranking-models.json'));
  return createSearchService({
    createEngine: loadEngineV4(nativePath),
    loadEmbedder,
    isDownloaded: isModelDownloaded,
    partOfSpeechModel: readIfThere(path.join(resourcesDir, 'pos-en.bin')),
    ranking: ranking ? JSON.parse(ranking.toString('utf-8')) : {},
    resourcesDir
  });
}

interface ParentPort {
  on(event: 'message', listener: (event: { data: RequestMessage }) => void): void;
  postMessage(message: ReplyMessage): void;
}

export function serve(port: ParentPort, create: (init: InitMessage) => ReturnType<typeof createSearchService> = serviceFor): void {
  let service: ReturnType<typeof createSearchService> | null = null;
  port.on('message', ({ data: { id, type, payload } }) => {
    if (type === 'init') {
      service = create(payload);
      return;
    }
    Promise.resolve()
      .then(() => service!.handle(type, payload))
      .then(
        (result) => port.postMessage({ id, ok: true, result }),
        (err) => port.postMessage({ id, ok: false, error: { message: String(err?.message || err), errorCode: err?.errorCode, errorParams: err?.errorParams } })
      );
  });
}

// WHY the check: tests import this file in plain Node, where there is no parent port
const parentPort = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (parentPort) serve(parentPort);
