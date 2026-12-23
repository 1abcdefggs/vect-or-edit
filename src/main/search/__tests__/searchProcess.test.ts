import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SearchRequest } from '../../../shared/search';
import type { Engine, SpaceHits } from '../engineV4';
import { SearchCore } from '../searchCore';
import { createSearchService, serve, type ServiceDeps } from '../searchProcess';
import type { ModelSpec, PlainItem } from '../protocol';

const PACKAGE = path.join(__dirname, '../../__tests__/fixtures/v4/sample-package');
const MODEL: ModelSpec = {
  id: 'Xenova/multilingual-e5-small', modelFolder: 'models', revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78', spaceId: 'F.embedding.e5small',
  dimensions: 2, maxTokens: 512, prefixes: { query: 'query: ', passage: 'passage: ' }
};
const ITEMS: PlainItem[] = [
  { id: 'apple', name: 'apple', definition: 'a fruit', provenance: { sourceId: 's' } },
  { id: 'pear', name: 'pear', definition: 'another fruit' }
];
const vectors = { refs: ['apple', 'pear'], data: new Float32Array([1, 0, 0, 1]), dimensions: 2 };
const request = (text: string, change: Partial<SearchRequest> = {}): SearchRequest => ({
  text, before: '', after: '', limit: 5, useVectors: true, minSimilarity: 0.5, dictionaries: {}, ...change
});

let searched: { fingerprint: any; vector: number[]; topK: number }[];
let engineFails: boolean;
let mixed: { refs: string[] }[];
let downloaded: boolean;
let embed: (text: string) => Promise<Float32Array>;

const engine = (): Engine => ({
  openPackage: async () => ({}),
  spaces: async () => [],
  loadVectors: async () => 0,
  addSpace: async () => 2,
  mixRows: async (_space, refs) => { mixed.push({ refs }); return refs.length; },
  rowVectors: (_space, refs) => refs.map((r) => (r === 'apple' ? new Float32Array([1, 0]) : r === 'pear' ? new Float32Array([0, 1]) : null)),
  async searchSpace(_space, { fingerprint, vectors: [v] }, { topK, refs }) {
    if (engineFails) throw Object.assign(new Error('other fingerprint'), { code: 'FingerprintMismatch' });
    searched.push({ fingerprint, vector: Array.from(v), topK });
    return [{ hits: [{ ref: 'pear', sim: 0.9 }], refs: (refs ?? []).map(() => 0.8), mean: 0.1, sd: 0.1, count: 2 } satisfies SpaceHits];
  }
});

const service = (change: Partial<ServiceDeps> = {}) => createSearchService({
  createEngine: engine,
  loadEmbedder: async () => ({ embed: (text) => embed(text) }),
  isDownloaded: () => downloaded,
  ...change
});

async function loaded(change: Partial<ServiceDeps> = {}) {
  const s = service(change);
  await s.handle('set-model', { model: MODEL });
  await s.handle('load-items', { slotId: 'a', name: 'fruit', items: ITEMS, sourceNames: { s: 'Source' }, vectors });
  return s;
}

beforeEach(() => {
  searched = [];
  mixed = [];
  vi.restoreAllMocks();
  engineFails = false;
  downloaded = true;
  embed = async () => new Float32Array([1, 0]);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('one search', () => {
  it('gives the word, what is similar, and the display fields', async () => {
    const answer = await (await loaded()).handle('search', { request: request('apple', { dictionaries: { a: { weight: 2 } } }) });
    expect(answer).toMatchObject({ kind: 'word', vectors: 'used' });
    expect(answer.words[0]).toMatchObject({ slotId: 'a', id: 'apple', kind: 'sense', name: 'apple', definition: 'a fruit', provenance: { sourceId: 's' }, breakdown: { weight: 2, dictionary: 'fruit', source: 'Source' } });
    expect(answer.similar.map((r) => r.id)).toEqual(['pear']);
    // A word: first its senses only, then what is close to its meaning
    expect(searched.map((s) => s.topK)).toEqual([0, 6]);
    expect(searched[0].fingerprint).toEqual({ revision: MODEL.revision, pooling: 'mean', normalize: true, metric: 'cosine', prefix: 'query: ', dim: 2, dtype: 'q8' });
  });

  it('searches with the weighted sum of the rows of the likely meaning, else with the query itself', async () => {
    const s = await loaded();
    const meaning = vi.spyOn(SearchCore.prototype, 'meaning').mockReturnValue(new Map([['a', { refs: ['apple', 'pear'], weights: [1, 3] }]]));
    await s.handle('search', { request: request('apple') });
    expect(searched.map((x) => x.vector)).toEqual([[1, 0], [1, 3]]);
    searched = [];
    meaning.mockReturnValue(null);
    await s.handle('search', { request: request('apple') });
    expect(searched.map((x) => x.vector)).toEqual([[1, 0], [1, 0]]);
  });

  it('asks a text once', async () => {
    await (await loaded()).handle('search', { request: request('nothing known') });
    expect(searched.map((x) => x.topK)).toEqual([5]);
  });

  it('mixes the rows of a package before its vectors are used', async () => {
    const space = { space: 'F.embedding.e5small', model: { id: MODEL.id, revision: MODEL.revision! }, dimensions: 2, storageDtype: 'float32', roles: { query: 'query: ', passage: 'passage: ' } };
    const mix = { refs: ['ex-00000001-n'], start: new Uint32Array([0, 0]), to: new Uint32Array(0), weight: new Float32Array(0) };
    vi.spyOn(SearchCore.prototype, 'mixOf').mockReturnValue(mix);
    const s = service({ createEngine: () => ({ ...engine(), spaces: async () => [space as any] }) });
    await s.handle('set-model', { model: MODEL });
    expect((await s.handle('load-package', { slotId: 'p', name: 'sample', dir: PACKAGE })).vectors.state).toBe('loaded');
    // By the ref of the vector row, which may name a word of the concept
    expect(mixed).toEqual([{ refs: ['ex-n1'] }]);
  });

  it('gives mixRows a shared row once, and every concept of it among the similar ones', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-shared-row-'));
    fs.cpSync(PACKAGE, dir, { recursive: true });
    const file = path.join(dir, 'ex.wn.json');
    const wn = JSON.parse(fs.readFileSync(file, 'utf-8'));
    // The one vector row names the entry, which now has a sense in both concepts
    wn['@graph'][0].entry[0].sense.push({ '@id': 'ex-n1-s2', synsetRef: 'ex-00000002-n' });
    fs.writeFileSync(file, JSON.stringify(wn));

    // WHY one source: ground.jsonl is then not read after the load, which would still run when the folder is removed
    const manifest = path.join(dir, 'manifest.json');
    const m = JSON.parse(fs.readFileSync(manifest, 'utf-8'));
    fs.writeFileSync(manifest, JSON.stringify({ ...m, sources: m.sources.slice(0, 1) }));
    const space = { space: 'F.embedding.e5small', model: { id: MODEL.id, revision: MODEL.revision! }, dimensions: 2, storageDtype: 'float32', roles: { query: 'query: ', passage: 'passage: ' } };
    let given: { refs: string[]; start: number[]; to: number[]; weight: number[] } | undefined;
    const s = service({
      createEngine: () => ({
        ...engine(),
        spaces: async () => [space as any],
        mixRows: async (_space, refs, mix) => { given = { refs, start: [...mix.start], to: [...mix.to], weight: [...mix.weight] }; return 1; },
        searchSpace: async () => [{ hits: [{ ref: 'ex-n1', sim: 0.9 }], refs: [], mean: 0.1, sd: 0.1, count: 1 }]
      })
    });
    try {
      await s.handle('set-model', { model: MODEL });
      expect((await s.handle('load-package', { slotId: 'p', name: 'sample', dir })).vectors.state).toBe('loaded');
      expect(given!.refs).toEqual(['ex-n1']);
      expect(given!.start).toEqual([0, given!.to.length]);
      expect(new Set(given!.to)).toEqual(new Set([0]));
      expect(given!.weight.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
      const answer = await s.handle('search', { request: request('nothing known') });
      expect(answer.similar.map((r) => r.id)).toEqual(['ex-00000001-n', 'ex-00000002-n']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ['the engine refuses', () => { engineFails = true; }],
    ['the model fails', () => { embed = async () => { throw new Error('boom'); }; }]
  ])('still gives words when %s, and logs the cause once', async (_name, breaks) => {
    const s = await loaded();
    breaks();
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    for (let i = 0; i < 2; i++) {
      const answer = await s.handle('search', { request: request('apple') });
      expect(answer.vectors).toBe('not-ready');
      expect(answer.words.map((r) => r.id)).toEqual(['apple']);
    }
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('says that the engine is missing, not that no dictionary fits', async () => {
    const s = await loaded({ createEngine: null });
    expect((await s.handle('search', { request: request('apple') })).vectors).toBe('no-engine');
  });

  it('says why there are no vectors', async () => {
    const s = await loaded();
    const state = async (change: Partial<SearchRequest> = {}) => (await s.handle('search', { request: request('apple', change) })).vectors;
    expect(await state({ useVectors: false })).toBe('off');
    expect(await state({ vector: [1, 0, 0] })).toBe('no-dictionary');
    await s.handle('set-vectors', { slotId: 'a', vectors: null });
    expect(await state()).toBe('no-dictionary');
    await s.handle('set-model', { model: null });
    expect(await state()).toBe('not-ready');
  });

  it('takes a vector made elsewhere when its length fits', async () => {
    const s = await loaded();
    embed = async () => { throw new Error('not asked'); };
    await s.handle('search', { request: request('apple', { vector: [0, 1] }) });
    expect(searched[0].vector).toEqual([0, 1]);
  });

  it('takes a vector made elsewhere without a local model, only when its length is that of the space', async () => {
    const s = service();
    await s.handle('load-items', { slotId: 'a', name: 'fruit', items: ITEMS, sourceNames: {}, vectors });
    const answer = await s.handle('search', { request: request('apple', { vector: [0, 1] }) });
    expect(answer.vectors).toBe('used');
    expect(answer.words.map((r) => r.id)).toEqual(['apple']);
    expect(answer.similar.map((r) => r.id)).toEqual(['pear']);
    expect((await s.handle('search', { request: request('apple', { vector: [0, 1, 0] }) })).vectors).toBe('no-dictionary');
    expect((await s.handle('search', { request: request('apple') })).vectors).toBe('not-ready');
  });

  it('asks a space made by another build of the model with that build\u2019s revision', async () => {
    const space = {
      space: 'F.embedding.e5small', model: { id: 'intfloat/multilingual-e5-small', revision: MODEL.revision! }, dimensions: 2, storageDtype: 'float32',
      pooling: 'mean', normalize: true, metric: 'cosine', roles: { query: 'query: ', passage: 'passage: ' }
    };
    const s = service({ createEngine: () => ({ ...engine(), spaces: async () => [space as any] }) });
// The selected build has a revision of its own; the space is accepted by the revision the registry records
    await s.handle('set-model', { model: { ...MODEL, revision: 'revision-of-the-other-build' } });
    expect((await s.handle('load-package', { slotId: 'p', name: 'sample', dir: PACKAGE })).vectors.state).toBe('loaded');
    await s.handle('search', { request: request('\u592a\u967d\u5149\u767a\u96fb') });
    expect(searched[0].fingerprint).toEqual({ revision: space.model.revision, pooling: 'mean', normalize: true, metric: 'cosine', prefix: 'query: ', dim: 2, dtype: 'q8' });
  });

  it('cuts the query to the length of a shorter dictionary', async () => {
    const s = service();
    await s.handle('set-model', { model: { ...MODEL, dimensions: 4 } });
    await s.handle('load-items', { slotId: 'a', name: 'fruit', items: ITEMS, sourceNames: {}, vectors });
    embed = async () => new Float32Array([3, 4, 5, 6]);
    await s.handle('search', { request: request('apple') });
    expect(searched[0].vector.map((x) => +x.toFixed(2))).toEqual([0.6, 0.8]);
  });

  it('answers only the newest request', async () => {
    const s = await loaded();
    let release!: () => void;
    let asked = 0;
    embed = async () => {
      if (++asked === 1) await new Promise<void>((resolve) => { release = resolve; });
      return new Float32Array([1, 0]);
    };
    const first = s.handle('search', { request: request('apple') });
    await vi.waitFor(() => expect(asked).toBe(1));
    const second = await s.handle('search', { request: request('pear') });
    release();
    expect(second.words.map((r) => r.id)).toEqual(['pear']);
    expect(await first).toMatchObject({ superseded: true, words: [], similar: [] });
  });
});

describe('the model and the dictionaries', () => {
  it('reports a model that is not downloaded, and loads it on the next call', async () => {
    const s = service();
    downloaded = false;
    expect((await s.handle('set-model', { model: MODEL })).model).toBe('not-downloaded');
    downloaded = true;
    expect((await s.handle('set-model', { model: MODEL })).model).toBe('ready');
  });

  it('lets a newer model call replace an older one', async () => {
    const asked: string[] = [];
    const s = service({ loadEmbedder: async (m) => { asked.push(m.id); return { embed: async () => new Float32Array(2) }; } });
    await Promise.all([s.handle('set-model', { model: { ...MODEL, id: 'old' } }), s.handle('set-model', { model: MODEL })]);
    expect(asked).toEqual([MODEL.id]);
  });

  it('makes a passage vector for a note', async () => {
    const s = await loaded();
    expect(await s.handle('embed', { text: 'note' })).toEqual({ vector: [1, 0], modelId: MODEL.id });
  });

  it('checks a package, loads it, searches it without a model and removes it', async () => {
    const s = service();
    expect(await s.handle('check-package', { dir: PACKAGE })).toEqual({ count: 2 });
    const load = await s.handle('load-package', { slotId: 'p', name: 'sample', dir: PACKAGE });
    expect(load).toMatchObject({ count: 2, lexiconId: 'ex', vectors: { state: 'none' } });
    const word = '\u592a\u967d\u5149\u767a\u96fb';
    expect((await s.handle('search', { request: request(word) })).words[0]).toMatchObject({ slotId: 'p', name: word, partOfSpeech: 'noun' });
    await s.handle('remove', { slotId: 'p' });
    expect((await s.handle('search', { request: request(word) })).words).toEqual([]);
  });

  it('answers through the parent port, with the code of a refusal', async () => {
    let listener!: (event: { data: any }) => void;
    const posted: any[] = [];
    serve({ on: (_e, l) => { listener = l; }, postMessage: (m) => posted.push(m) }, () => service());
    listener({ data: { id: 1, type: 'init', payload: {} } });
    listener({ data: { id: 2, type: 'check-package', payload: { dir: __dirname } } });
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ id: 2, ok: false, error: { errorCode: 'error_v4_missing' } });
  });
});
