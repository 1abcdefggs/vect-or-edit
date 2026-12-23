import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const showMessageBox = vi.fn();
vi.mock('electron', () => ({
  app: { getLocale: () => 'en', getPath: () => os.tmpdir() },
  dialog: { showMessageBox: (...args: unknown[]) => showMessageBox(...args) }
}));
vi.mock('../engine/rustEngine', () => ({ getEngine: () => null, getVault: () => null }));
vi.mock('../search/searchHost', async () => (await import('./fakeSearchHost')).module);
vi.mock('../embeddingModelStore', () => ({ getModelFolderState: () => ({ path: 'models' }) }));

import { openV4Package, readV4Info, V4PackageError } from '../engine/v4Package';
import { applyEmbeddingModel, clearKnowledgeSlots, detectFileKind, knowledgeSlots, loadKnowledgeJson, reloadCombinedKnowledgeIndex, setActiveEmbeddingModel } from '../engine/knowledgeManager';
import { chooseSpace, indexPackage, loadPackageVectors, readRowRefs } from '../search/packageDictionary';
import { SearchCore } from '../search/searchCore';
import { fake as host } from './fakeSearchHost';
import { placeImportedFile } from '../engine/dictionaryImport';
import { knowledgeDir } from '../storageRoots';

const SAMPLE = path.join(__dirname, 'fixtures', 'v4', 'sample-package');
const E5 = { id: 'Xenova/multilingual-e5-small', dimensions: 384 };
const win = {} as any;
let root: string;
let dir: string;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'v4-pkg-'));
  dir = path.join(root, '\u898b\u672c\u30d1\u30c3\u30b1\u30fc\u30b8');
  fs.cpSync(SAMPLE, dir, { recursive: true });
  showMessageBox.mockReset();
  host.reset();
  clearKnowledgeSlots();
  setActiveEmbeddingModel(E5.id);
  await reloadCombinedKnowledgeIndex();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const file = (name: string) => path.join(dir, name);
function edit(name: string, change: (json: any) => void): void {
  const json = JSON.parse(fs.readFileSync(file(name), 'utf-8'));
  change(json);
  fs.writeFileSync(file(name), JSON.stringify(json));
}
const codeOf = async () => openV4Package(dir).then(() => 'loaded', (e) => (e as V4PackageError).errorCode);

/** The package as the search process holds it */
async function load(refs?: Set<string>) {
  const content = await openV4Package(dir);
  return indexPackage(content, new SearchCore(), 'slot_1', refs ?? (await readRowRefs(dir)));
}

describe('a concept of a package', () => {
  it('reads the sample: the display fields, with source and proposed relation', async () => {
    const pkg = await load();
    await pkg.loadSources();
    expect(pkg.fields('ex-00000001-n')).toEqual({
      name: '\u592a\u967d\u5149\u767a\u96fb', reading: '\u305f\u3044\u3088\u3046\u3053\u3046\u306f\u3064\u3067\u3093', definition: 'sample definition (TODO: source text)',
      synonyms: [], code: '', category: '', partOfSpeech: 'noun', proposedRelations: { similar: ['\u767a\u96fb'] }, provenance: { sourceId: 'src-sample' }
    });
    expect(pkg.fields('ex-00000002-n')).not.toHaveProperty('provenance');
    expect(pkg.fields('ex-none')).toBeNull();
    const content = await openV4Package(dir);
    expect(content).toMatchObject({ lexiconId: 'ex', count: 2, knowledgeVersion: '0.1' });
    expect(content.sources.map((s) => s.id)).toEqual(['oewn', 'src-sample']);
  });

  it('gives the only source of a manifest without ground.jsonl', async () => {
    edit('manifest.json', (m) => { m.sources = m.sources.slice(0, 1); });
    fs.rmSync(file('ground.jsonl'));
    expect((await load()).fields('ex-00000002-n')).toHaveProperty('provenance', { sourceId: 'oewn' });
  });

  it('maps a vector row of a word to its concept, the concept\u2019s own row first', async () => {
    const pkg = await load();
    expect(pkg.rowOf('ex-00000001-n')).toBe('ex-n1');
    expect(pkg.conceptsOf('ex-n1')).toEqual(['ex-00000001-n']);
    expect((await load(new Set(['ex-n1', 'ex-00000001-n']))).rowOf('ex-00000001-n')).toBe('ex-00000001-n');
  });

  it('lists the other words as synonyms and leaves out an unknown part of speech', async () => {
    edit('ex.wn.json', (j) => {
      const lex = j['@graph'][0];
      lex.entry.push({ '@id': 'ex-n3', lemma: { writtenForm: '\u30bd\u30fc\u30e9\u30fc\u767a\u96fb' }, partOfSpeech: 'noun', sense: [{ '@id': 'ex-n3-s1', synsetRef: 'ex-00000001-n' }] });
      lex.synset[0].partOfSpeech = 'unknown';
      lex.synset[0].members.push('ex-n3-s1');
      delete lex.entry[0].partOfSpeech;
    });
    const solar = (await load()).fields('ex-00000001-n')!;
    expect(solar.synonyms).toEqual(['\u30bd\u30fc\u30e9\u30fc\u767a\u96fb']);
    expect(solar).not.toHaveProperty('partOfSpeech');
  });

  it.each([
    ['missing', (m: any) => { delete m.format; }],
    ['unknown', (m: any) => { m.format = 'other'; }],
    ['of another major version', (m: any) => { m.formatVersion = '5.0'; }]
  ])('refuses a marker that is %s', async (_name, change) => {
    edit('manifest.json', change);
    expect(await codeOf()).toBe('error_v4_marker');
  });

  it('reads any 4.x', async () => {
    edit('manifest.json', (m) => { m.formatVersion = '4.7'; });
    expect(await codeOf()).toBe('loaded');
  });

  it('refuses a missing or broken lexicon file', async () => {
    fs.writeFileSync(file('ex.wn.json'), '{ broken');
    expect(await codeOf()).toBe('error_v4_missing');
    fs.rmSync(file('ex.wn.json'));
    expect(await codeOf()).toBe('error_v4_missing');
  });

  it('refuses a sense whose synset is not there', async () => {
    edit('ex.wn.json', (j) => { j['@graph'][0].entry[0].sense[0].synsetRef = 'ex-none'; });
    expect(await codeOf()).toBe('error_v4_broken');
  });

  it.each(['../ex.wn.json', 'sub/../../ex.wn.json', 'C:/ex.wn.json', '/ex.wn.json'])('refuses the file name %s', async (name) => {
    edit('manifest.json', (m) => { m.lexicons[0].file = name; });
    expect(await codeOf()).toBe('error_v4_path');
  });

  it('refuses a link that leaves the folder', async () => {
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    fs.copyFileSync(file('ex.wn.json'), path.join(outside, 'ex.wn.json'));
    // A junction needs no special right on Windows
    fs.symlinkSync(outside, file('link'), 'junction');
    edit('manifest.json', (m) => { m.lexicons[0].file = 'link/ex.wn.json'; });
    expect(await codeOf()).toBe('error_v4_path');
  });

  it('keeps sense relations, each target once', async () => {
    edit('ex.wn.json', (j) => {
      const relation = { relType: 'antonym', target: 'ex-n2-s1' };
      j['@graph'][0].entry[0].sense[0].relations = [relation, relation];
    });
    expect((await load()).fields('ex-00000001-n')!.relations).toEqual({ antonym: ['\u767a\u96fb'] });
  });

  it('keeps the layer weights of intent.json', async () => {
    fs.writeFileSync(file('intent.json'), JSON.stringify({ version: 1, layerWeights: { L1: 0.9 } }));
    expect((await openV4Package(dir)).layerWeights).toEqual({ L1: 0.9 });
    expect((await readV4Info(dir)).header.layerWeights).toEqual({ L1: 0.9 });
  });
});

describe('the vector space of a package', () => {
  const spec = { id: E5.id, modelFolder: '', revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78', spaceId: 'F.embedding.e5small', dimensions: 384, maxTokens: 512, prefixes: { query: 'query: ', passage: 'passage: ' } };
  const space = (change: any = {}) => ({
    space: 'F.embedding.e5small', model: { id: 'intfloat/multilingual-e5-small', revision: spec.revision }, dimensions: 384, storageDtype: 'float32',
    runDtype: 'q8', pooling: 'mean', normalize: true, metric: 'cosine', roles: spec.prefixes, textTemplate: { id: 'nameLabelDefinition', version: '1' }, ...change
  });

  it.each([E5.id, 'intfloat/multilingual-e5-small'])('takes a space made by %s', (id) => {
    expect(chooseSpace([space({ model: { id, revision: spec.revision } })], spec).space).toBeTruthy();
  });

  it.each([
    ['model', { model: { id: 'other/model', revision: 'x' } }],
    ['revision', { model: { id: E5.id, revision: 'abc' } }],
    ['dimensions', { dimensions: 256 }],
    ['dtype', { storageDtype: 'int8' }]
  ])('reports a mismatch when the %s differs', (_name, change) => {
    const chosen = chooseSpace([space(change)], spec);
    expect(chosen.space).toBeNull();
    expect(chosen.mismatch).toBeDefined();
  });

  it('takes the default template before a variant', () => {
    expect(chooseSpace([space({ space: 'F.embedding.e5small.name' }), space()], spec).space!.space).toBe('F.embedding.e5small');
  });

  it('says what became of the vectors', async () => {
    const engine = (spaces: any[], fail = false) => () => ({ openPackage: async () => ({}), spaces: async () => spaces, loadVectors: async () => { if (fail) throw new Error('matrix'); return 1; } }) as any;
    const state = async (model: any, factory: any) => (await loadPackageVectors(dir, model, factory)).vectors.state;
    expect(await state(spec, engine([space()]))).toBe('loaded');
    expect(await state(null, engine([space()]))).toBe('unchecked');
    expect(await state(spec, engine([]))).toBe('none');
    expect(await state(spec, engine([space({ dimensions: 2 })]))).toBe('mismatch');
    expect(await state(spec, engine([space()], true))).toBe('failed');
    expect(await state(spec, null)).toBe('failed');
  });
});

describe('a package as a dictionary', () => {
  const slot = (filePath: string) => ({ id: 'slot_1', name: path.basename(filePath), filePath, itemCount: 2 });

  it('passes the check of adding, as folder or manifest.json', async () => {
    expect(await detectFileKind(file('manifest.json'))).toBe('knowledge');
    expect((await openV4Package(file('manifest.json'))).count).toBe(2);
  });

  it('is loaded by the search process, and its state comes from the vectors', async () => {
    knowledgeSlots.push(slot(dir));
    expect(await reloadCombinedKnowledgeIndex()).toBe(2);
    expect(host.sent('load-package')).toEqual([expect.objectContaining({ slotId: 'slot_1', dir })]);
    expect(knowledgeSlots[0]).toMatchObject({ lexiconId: 'ex', itemCount: 2, textOnly: false, compat: { state: 'ok', kbModel: E5.id }, version: { knowledgeVersion: '0.1' } });
  });

  it('gets the mismatch notice for another selected model', async () => {
    host.vectors = { state: 'mismatch', model: E5.id, dimension: 384 };
    knowledgeSlots.push(slot(dir));
    await reloadCombinedKnowledgeIndex();
    expect(knowledgeSlots[0]).toMatchObject({ textOnly: true, compat: { state: 'excluded', reason: 'space-mismatch', kbModel: E5.id } });
  });

  it('takes the vector state from the reply of a replaced model call', async () => {
    host.vectors = { state: 'unchecked' } as any;
    knowledgeSlots.push(slot(dir));
    await reloadCombinedKnowledgeIndex();
    const replies = [{ model: 'ready', packages: { slot_1: { state: 'loaded', model: E5.id, dimension: 384 } } }, { model: 'ready', packages: {} }];
    host.reply = (type) => (type === 'set-model' ? replies.shift() : undefined);
    await Promise.all([applyEmbeddingModel(), applyEmbeddingModel()]);
    expect(knowledgeSlots[0]).toMatchObject({ compat: { state: 'ok' } });
  });

  it('never puts the state of an older model over that of a newer one', async () => {
    knowledgeSlots.push(slot(dir));
    await reloadCombinedKnowledgeIndex();
    let late!: (reply: unknown) => void;
    const replies = [new Promise((resolve) => { late = resolve; }), { model: 'ready', packages: { slot_1: { state: 'mismatch', model: E5.id, dimension: 384 } } }];
    host.reply = (type) => (type === 'set-model' ? replies.shift() : undefined);
    const older = applyEmbeddingModel();
    await applyEmbeddingModel();
    late({ model: 'ready', packages: { slot_1: { state: 'loaded', model: E5.id, dimension: 384 } } });
    await older;
    expect(knowledgeSlots[0]).toMatchObject({ compat: { state: 'excluded', reason: 'space-mismatch' } });
  });

  it('is copied whole, once, and never over another package', async () => {
    const ws = path.join(root, 'ws');
    const first = await placeImportedFile(win, dir, 'knowledge', 'copy', ws);
    expect(first).toBe(path.join(knowledgeDir(ws), '\u898b\u672c\u30d1\u30c3\u30b1\u30fc\u30b8'));
    expect(fs.readdirSync(first as string).sort()).toEqual(fs.readdirSync(dir).sort());
    // The same content again: the earlier copy is used, and the collection still holds one entry
    expect(await placeImportedFile(win, dir, 'knowledge', 'copy', ws)).toBe(first);
    expect(fs.readdirSync(knowledgeDir(ws))).toEqual(['\u898b\u672c\u30d1\u30c3\u30b1\u30fc\u30b8']);
    expect(showMessageBox).not.toHaveBeenCalled();

    edit('manifest.json', (m) => { m.package.version = '0.2'; });
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    expect(await placeImportedFile(win, dir, 'knowledge', 'copy', ws)).toBe(`${first} (2)`);
    expect(JSON.parse(fs.readFileSync(path.join(first as string, 'manifest.json'), 'utf-8')).package.version).toBe('0.1');
  });

  it('is read where it is as a reference', async () => {
    expect(await placeImportedFile(win, dir, 'knowledge', 'reference', path.join(root, 'ws'))).toBe(dir);
  });

  it('leaves a v3 file as before', async () => {
    const v3 = path.join(root, 'kb_a.json');
    fs.writeFileSync(v3, JSON.stringify({ schemaVersion: '3.0', lexicon: { '@id': 'a', language: 'ja' }, concepts: [{ id: 'c1', labels: [{ kind: 'pref', text: '\u8a9e' }] }] }));
    expect((await loadKnowledgeJson(v3)).normalized).toMatchObject({ format: 'v3', textOnly: true });
  });
});

describe('the information panel of a package', () => {
  it('gives every attribution field of a source, and the notice as it is written', async () => {
    edit('manifest.json', (m) => { Object.assign(m.sources[0].meta, { citation: 'A citation', publisher: 'A publisher' }); });
    fs.writeFileSync(file('NOTICE.md'), '<b>Line 1</b>\nLine 2\n');
    const info = await readV4Info(dir);
    expect(info.sources[0]).toMatchObject({ citation: 'A citation', publisher: 'A publisher', creator: 'Open English WordNet team' });
    expect(info.notice).toBe('<b>Line 1</b>\nLine 2');
  });

  it('has no notice without NOTICE.md, and marks a cut one', async () => {
    fs.rmSync(file('NOTICE.md'), { force: true });
    expect(await readV4Info(dir)).not.toHaveProperty('notice');
    fs.writeFileSync(file('NOTICE.md'), 'a'.repeat(300 * 1024));
    const { notice } = await readV4Info(dir);
    expect(notice).toBe(`${'a'.repeat(256 * 1024)}\n\u2026`);
  });

  it('keeps the reason of a refused package on the slot after a reload', async () => {
    edit('manifest.json', (m) => { m.format = 'other'; });
    host.fail = (type) => (type === 'load-package' ? Object.assign(new Error('refused'), { errorCode: 'error_v4_marker', errorParams: { file: path.basename(dir) } }) : null);
    knowledgeSlots.push({ id: 'slot_1', name: 'p', filePath: dir, itemCount: 2 });
    await reloadCombinedKnowledgeIndex();
    expect(knowledgeSlots[0].compat).toMatchObject({ state: 'unreadable', errorCode: 'error_v4_marker', errorParams: { file: path.basename(dir) } });
  });
});

