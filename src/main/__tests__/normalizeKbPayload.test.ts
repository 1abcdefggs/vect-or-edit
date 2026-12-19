import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Every knowledge file shape the Editor reads becomes the same flat items: arrays, entities, v2 concepts and v3
// (inline vectors, or vectors in kb_<domain>.safetensors next to the JSON).
let userData = '';
const engine = { loadKnowledgeBaseFromString: vi.fn(), buildIndex: vi.fn() };
vi.mock('electron', () => ({ app: { getPath: () => userData } }));
vi.mock('../engine/rustEngine', () => ({ getEngine: () => engine, getVault: () => null }));

const km = await import('../engine/knowledgeManager');
const { readSafetensorsMatrix } = await import('../engine/kbSeparateVectors');

/** A safetensors file as the Generate writer makes it: 8-byte LE header length, JSON header, F32 data */
function safetensors(tensors: Record<string, { rows: number[][]; dtype?: string; shape?: number[] }>): Buffer {
  const header: any = {};
  const parts: Buffer[] = [];
  let offset = 0;
  for (const [key, t] of Object.entries(tensors)) {
    const flat = t.rows.flat();
    const data = Buffer.alloc(flat.length * 4);
    flat.forEach((v, i) => data.writeFloatLE(v, i * 4));
    header[key] = { dtype: t.dtype ?? 'F32', shape: t.shape ?? [t.rows.length, t.rows[0]?.length ?? 0], data_offsets: [offset, offset + data.length] };
    offset += data.length;
    parts.push(data);
  }
  header.__metadata__ = { format: 'pt' };
  const h = Buffer.from(JSON.stringify(header), 'utf-8');
  const len = Buffer.alloc(8);
  len.writeBigUInt64LE(BigInt(h.length));
  return Buffer.concat([len, h, ...parts]);
}

/** The same file with other data_offsets for the tensor "embeddings" */
function withOffsets(buf: Buffer, offsets: number[]): Buffer {
  const len = Number(buf.readBigUInt64LE(0));
  const header = JSON.parse(buf.subarray(8, 8 + len).toString('utf-8'));
  header.embeddings.data_offsets = offsets;
  const h = Buffer.from(JSON.stringify(header), 'utf-8');
  const l = Buffer.alloc(8);
  l.writeBigUInt64LE(BigInt(h.length));
  return Buffer.concat([l, h, buf.subarray(8 + len)]);
}

const lexicon = { '@context': { '@language': 'en' }, '@id': 'test', '@type': 'lime:Lexicon', label: 'Test', language: 'en', email: 'a@example.org', license: 'https://creativecommons.org/licenses/by/4.0/', version: '1.2.0' };

/** Two concepts; the first has a French and an English definition, members link it to a form with a reading */
function v3Concepts(embeddings: (i: number) => any[]) {
  return [
    {
      id: 'test:c1', notations: [{ scheme: 'legacy-id', value: 'x1' }, { scheme: 'catalog', value: 'A1' }], depth: 0, review: 'reviewed', facet: 'F.concept',
      labels: [
        { kind: 'pref', lang: 'fr', text: 'apple (fr)', provenance: { source: 'src1' } },
        { kind: 'pref', lang: 'en', text: 'apple' },
        { kind: 'alt', lang: 'en', text: 'eating apple' },
        { kind: 'hidden', lang: 'en', text: 'aple' }
      ],
      definition: [{ gloss: 'A fruit (fr).', language: 'fr' }, { gloss: 'A round fruit.', language: 'en', sourceSense: 'test:c1-s1' }],
      members: ['f1'],
      senses: [{ id: 'test:c1-s1', example: [{ value: 'An example.', language: 'en' }] }],
      embeddings: embeddings(0)
    },
    {
      id: 'test:c2', notations: [], depth: 1, review: 'unreviewed',
      labels: [{ kind: 'pref', lang: 'en', text: 'banana' }],
      definition: [{ gloss: 'A long fruit (fr).', language: 'fr' }],
      senses: [{ id: 'test:c2-s1' }],
      embeddings: embeddings(1)
    }
  ];
}

const v3Forms = [
  { id: 'f1', writtenForm: 'apple', reading: [{ value: 'AP-uhl' }], senses: ['test:c1-s1'] },
  // Linked by sense only (no members on c2)
  { id: 'f2', writtenForm: 'banana', reading: [{ value: 'buh-NA-nuh' }], senses: ['test:c2-s1'] }
];

function v3Inline() {
  return {
    kind: 'knowledge', schemaVersion: '3.0', domain: 'fruit', lexicon, knowledgeVersion: '1.2.0', generatorVersion: '0.3.17',
    embedding: { model: 'Xenova/multilingual-e5-small', spaceId: 'F.embedding.e5small', dimension: 2 },
    forms: v3Forms,
    concepts: v3Concepts((i) => [
      { facet: 'F.embedding.other', dim: 3, vector: [9, 9, 9] },
      { facet: 'F.embedding.e5small', dim: 2, vector: i === 0 ? [1, 0] : [0, 1] }
    ])
  };
}

function v3Separate(rows: [number, number] = [1, 0]) {
  return {
    kind: 'knowledge', schemaVersion: '3.0-separate-vectors', domain: 'fruit', lexicon,
    embeddingProfiles: [{ profileId: 'e5', facet: 'F.embedding.e5small', model: 'Xenova/multilingual-e5-small', spaceId: 'F.embedding.e5small', dimension: 2, tensorKey: 'embeddings' }],
    forms: v3Forms,
    concepts: v3Concepts((i) => [{ profileId: 'e5', rowIndex: rows[i] }])
  };
}

const expectedC1 = {
  id: 'test:c1', name: 'apple', reading: 'AP-uhl', definition: 'A round fruit.', code: 'catalog: A1',
  synonyms: ['eating apple'], category: '', facet: 'F.concept', embeddingFacet: 'F.embedding.e5small'
};

describe('normalizeKbPayload', () => {
  it('keeps arrays and entities as they are', () => {
    const arr = [{ id: 'a', vector: [1, 0] }];
    expect(km.normalizeKbPayload(arr)).toEqual({ items: arr, format: 'array', skipped: 0, textOnly: false });
    const entities = [{ id: 'e', vector: [0, 1] }];
    expect(km.normalizeKbPayload({ domain: 'd', entities })).toEqual({ items: entities, format: 'entities', skipped: 0, textOnly: false });
    expect(km.normalizeKbPayload({ foo: 1 })).toEqual({ items: [], format: 'unknown', skipped: 0, textOnly: false });
  });

  it('reads v2 concepts as before (definition and reading from the first sense)', () => {
    const v2 = {
      schemaVersion: '2.0',
      forms: [{ id: 'f', writtenForm: 'x', reading: [{ value: 'ex' }], senses: ['s1'] }],
      concepts: [
        { id: 'c1', category: 'cat', labels: [{ kind: 'pref', text: 'X', provenance: { p: 1 } }, { kind: 'alt', text: 'Y' }], notations: [{ scheme: 'S', value: '1' }], senses: [{ id: 's1', definition: 'def' }], embeddings: [{ facet: 'F.embedding.a', vector: [1, 2] }] },
        { id: 'c2', labels: [], senses: [], embeddings: [] }
      ]
    };
    expect(km.normalizeKbPayload(v2)).toEqual({
      items: [{ id: 'c1', name: 'X', reading: 'ex', definition: 'def', code: 'S: 1', synonyms: ['Y'], category: 'cat', facet: 'F.concept', embeddingFacet: 'F.embedding.a', provenance: { p: 1 }, vector: [1, 2] }],
      format: 'concepts', skipped: 1, textOnly: false
    });
  });

  it('reads a v2 file without vectors as text-only', () => {
    const n = km.normalizeKbPayload({ concepts: [{ id: 'c1', labels: [{ kind: 'pref', text: 'X' }], senses: [{ id: 's', definition: 'd' }] }] });
    expect(n.textOnly).toBe(true);
    expect(n.items[0]).not.toHaveProperty('vector');
    expect(n.items[0].definition).toBe('d');
  });

  it('reads v3 inline: lexicon-language name and definition, reading from members and senses, the header space', () => {
    const n = km.normalizeKbPayload(v3Inline());
    expect(n.format).toBe('v3');
    expect(n.textOnly).toBe(false);
    expect(n.skipped).toBe(0);
    expect(n.items).toEqual([
      { ...expectedC1, vector: [1, 0] },
      { id: 'test:c2', name: 'banana', reading: 'buh-NA-nuh', definition: 'A long fruit (fr).', code: '', synonyms: [], category: '', facet: 'F.concept', embeddingFacet: 'F.embedding.e5small', vector: [0, 1] }
    ]);
  });

  it('falls back to the first pref label and definition when none is in the lexicon language', () => {
    const p = v3Inline();
    p.lexicon = { ...lexicon, language: 'de' };
    const n = km.normalizeKbPayload(p);
    expect(n.items[0].name).toBe('apple (fr)');
    expect(n.items[0].definition).toBe('A fruit (fr).');
    expect(n.items[0].provenance).toEqual({ source: 'src1' });
  });

  it('matches the primary language subtag (en-GB lexicon, en definition)', () => {
    const p = v3Inline();
    p.lexicon = { ...lexicon, language: 'en-GB' };
    expect(km.normalizeKbPayload(p).items[0].definition).toBe('A round fruit.');
  });

  it('still accepts the draft schemaVersion values', () => {
    expect(km.normalizeKbPayload({ ...v3Inline(), schemaVersion: '3.0-draft' }).format).toBe('v3');
    expect(km.normalizeKbPayload({ ...v3Separate(), schemaVersion: '3.0-separate-vectors-draft' }).format).toBe('v3-separate');
  });

  it('passes over non-object entries in v3 instead of failing the whole file', () => {
    const p: any = v3Inline();
    p.concepts.push(null, 7);
    p.forms.push(null);
    p.embedding = { ...p.embedding };
    const c1 = p.concepts[0];
    c1.labels.unshift(null);
    c1.definition.unshift(null);
    c1.senses.unshift(null);
    c1.notations.unshift(null);
    c1.embeddings.unshift(null);
    c1.members.unshift(null);
    const n = km.normalizeKbPayload(p);
    expect(n.skipped).toBe(2);
    expect(n.items[0]).toEqual({ ...expectedC1, vector: [1, 0] });
    const s: any = v3Separate();
    s.concepts[0].embeddings.unshift(null);
    s.embeddingProfiles.unshift(null);
    expect(km.normalizeKbPayload(s).items).toHaveLength(2);
  });

  it('reads v3 inline without vectors as text-only', () => {
    const p: any = v3Inline();
    for (const c of p.concepts) delete c.embeddings;
    const n = km.normalizeKbPayload(p);
    expect(n.textOnly).toBe(true);
    expect(n.items).toHaveLength(2);
    expect(n.items[0]).toEqual({ ...expectedC1, embeddingFacet: null });
  });

  it('reads v3 separate-vectors without its vector table as text-only', () => {
    const n = km.normalizeKbPayload(v3Separate());
    expect(n.format).toBe('v3-separate');
    expect(n.textOnly).toBe(true);
    expect(n.items.map((i) => i.definition)).toEqual(['A round fruit.', 'A long fruit (fr).']);
    expect(n.items.every((i) => !('vector' in i))).toBe(true);
  });
});

describe('readSlotInfoHeader', () => {
  const base = { domain: 'fruit', fidelity_score: null, is_sanitized: null };
  it('keeps the top-level fields of v2 and older files', () => {
    expect(km.readSlotInfoHeader({ domain: 'd', version: '0.3.0', dimension: 384, metric: 'cosine', is_sanitized: true, entities: [] })).toEqual({
      domain: 'd', version: '0.3.0', dimension: 384, metric: 'cosine', fidelity_score: null, is_sanitized: true, schemaVersion: null
    });
  });

  it('reads version, dimension and metric of v3 inline from its header', () => {
    const p: any = v3Inline();
    expect(km.readSlotInfoHeader(p)).toEqual({ ...base, version: '1.2.0', dimension: 2, metric: null, schemaVersion: '3.0' });
    p.embedding.metric = 'cosine';
    delete p.knowledgeVersion;
    expect(km.readSlotInfoHeader(p)).toMatchObject({ version: '1.2.0', metric: 'cosine' });
  });

  it('reads v3 separate-vectors from the loaded profile, and no dimension when none was loaded', () => {
    expect(km.readSlotInfoHeader(v3Separate(), 'e5')).toEqual({ ...base, version: '1.2.0', dimension: 2, metric: null, schemaVersion: '3.0-separate-vectors' });
    expect(km.readSlotInfoHeader(v3Separate())).toMatchObject({ dimension: null, metric: null });
  });
});

describe('readSafetensorsMatrix', () => {
  it('reads an F32 matrix and refuses other dtypes and broken offsets', () => {
    const buf = safetensors({ embeddings: { rows: [[1, 2], [3, 4]] } });
    const m = readSafetensorsMatrix(buf, 'embeddings');
    expect([m.rows, m.cols, Array.from(m.data)]).toEqual([2, 2, [1, 2, 3, 4]]);
    expect(() => readSafetensorsMatrix(buf, 'other')).toThrow(/no tensor/);
    expect(() => readSafetensorsMatrix(safetensors({ embeddings: { rows: [[1, 2]], dtype: 'F16' } }), 'embeddings')).toThrow(/F32/);
    expect(() => readSafetensorsMatrix(safetensors({ embeddings: { rows: [[1, 2]], shape: [2, 2] } }), 'embeddings')).toThrow(/offsets/);
    expect(() => readSafetensorsMatrix(Buffer.alloc(4), 'embeddings')).toThrow(/too small/);
    // A negative or non-integer start is refused even when the length matches the shape
    expect(() => readSafetensorsMatrix(withOffsets(buf, [-4, 12]), 'embeddings')).toThrow(/offsets/);
    expect(() => readSafetensorsMatrix(withOffsets(buf, [0.5, 16.5]), 'embeddings')).toThrow(/offsets/);
    expect(() => readSafetensorsMatrix(withOffsets(buf, [8, 24]), 'embeddings')).toThrow(/offsets/);
  });
});

describe('loading knowledge files from disk', () => {
  let dir = '';
  let warn: ReturnType<typeof vi.spyOn>;
  const writeJson = (name: string, data: any) => {
    const p = path.join(dir, name);
    fs.writeFileSync(p, JSON.stringify(data));
    return p;
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-kb-v3-'));
    userData = dir;
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    engine.loadKnowledgeBaseFromString.mockReset();
    engine.buildIndex.mockReset();
    km.clearKnowledgeSlots();
  });
  afterEach(() => {
    warn.mockRestore();
    km.clearKnowledgeSlots();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('resolves separate vectors from kb_<domain>.safetensors next to the JSON', async () => {
    // The JSON name differs from the domain: the matrix file is found by the domain
    const json = writeJson('copied name.json', v3Separate([1, 0]));
    fs.writeFileSync(path.join(dir, 'kb_fruit.safetensors'), safetensors({ embeddings: { rows: [[0, 1], [1, 0]] } }));
    const { normalized, vectorProfileId } = await km.loadKnowledgeJson(json);
    expect(vectorProfileId).toBe('e5');
    expect(normalized.textOnly).toBe(false);
    expect(normalized.items).toEqual([
      { ...expectedC1, vector: [1, 0] },
      expect.objectContaining({ id: 'test:c2', vector: [0, 1] })
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['the file is missing', null, [0, 1] as [number, number]],
    ['the columns differ from the profile', { embeddings: { rows: [[1, 2, 3], [4, 5, 6]] } }, [0, 1] as [number, number]],
    ['the tensor key is absent', { other: { rows: [[1, 0], [0, 1]] } }, [0, 1] as [number, number]],
    ['a row index is out of range', { embeddings: { rows: [[1, 0], [0, 1]] } }, [0, 2] as [number, number]],
    ['a row is used twice', { embeddings: { rows: [[1, 0], [0, 1]] } }, [1, 1] as [number, number]]
  ])('loads text-only with a warning when %s', async (_label, tensors, rows) => {
    const json = writeJson('kb_fruit.json', v3Separate(rows));
    if (tensors) fs.writeFileSync(path.join(dir, 'kb_fruit.safetensors'), safetensors(tensors as any));
    const { normalized, vectorProfileId } = await km.loadKnowledgeJson(json);
    expect(vectorProfileId).toBeUndefined();
    expect(normalized.textOnly).toBe(true);
    expect(normalized.items).toHaveLength(2);
    expect(warn).toHaveBeenCalled();
  });

  it('loads text-only when the tensor data offsets start before the data', async () => {
    const json = writeJson('kb_fruit.json', v3Separate());
    fs.writeFileSync(path.join(dir, 'kb_fruit.safetensors'), withOffsets(safetensors({ embeddings: { rows: [[1, 0], [0, 1]] } }), [-4, 12]));
    const { normalized, vectorProfileId } = await km.loadKnowledgeJson(json);
    expect(vectorProfileId).toBeUndefined();
    expect(normalized.textOnly).toBe(true);
    expect(warn).toHaveBeenCalled();
  });

  it('loads text-only when the safetensors file is damaged', async () => {
    const json = writeJson('kb_fruit.json', v3Separate());
    fs.writeFileSync(path.join(dir, 'kb_fruit.safetensors'), Buffer.from([255, 255, 255, 255, 255, 255, 255, 0, 1, 2]));
    const { normalized } = await km.loadKnowledgeJson(json);
    expect(normalized.textOnly).toBe(true);
    expect(warn).toHaveBeenCalled();
  });

  it('builds the index from v3 separate vectors and takes the space and version from the profile and lexicon', async () => {
    const json = writeJson('kb_fruit.json', v3Separate([0, 1]));
    fs.writeFileSync(path.join(dir, 'kb_fruit.safetensors'), safetensors({ embeddings: { rows: [[1, 0], [0, 1]] } }));
    km.knowledgeSlots.push({ id: 's1', name: 'kb_fruit.json', filePath: json, itemCount: 2 });
    let received = '';
    engine.loadKnowledgeBaseFromString.mockImplementation(async (s: string) => { received = s; return 2; });
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(2);
    expect(JSON.parse(received).map((i: any) => [i.id, i.vector, i.slotId])).toEqual([['test:c1', [1, 0], 's1'], ['test:c2', [0, 1], 's1']]);
    const slot = km.knowledgeSlots[0];
    expect(slot.compat).toMatchObject({ state: 'unchecked', kbModel: 'Xenova/multilingual-e5-small', kbDimension: 2 });
    expect(slot.version).toEqual({ knowledgeVersion: '1.2.0', generatorVersion: undefined });
    expect(km.getSlotVectorProfileId('s1')).toBe('e5');
    // The text search cache never holds vectors
    expect(km.slotItemsCache.get('s1')?.every((i: any) => !('vector' in i))).toBe(true);
  });

  it('keeps a v3 separate dictionary without its matrix out of the vector index and in the text search', async () => {
    const json = writeJson('kb_fruit.json', v3Separate());
    km.knowledgeSlots.push({ id: 's1', name: 'kb_fruit.json', filePath: json, itemCount: 2 });
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(0);
    expect(engine.loadKnowledgeBaseFromString).not.toHaveBeenCalled();
    expect(km.knowledgeSlots[0].compat).toMatchObject({ state: 'excluded', reason: 'no-vectors' });
    expect(km.getSlotVectorProfileId('s1')).toBeUndefined();
    expect(km.slotItemsCache.get('s1')).toHaveLength(2);
  });

  it('takes the space of a v3 inline file from its embedding header', async () => {
    const json = writeJson('kb_fruit.json', v3Inline());
    km.knowledgeSlots.push({ id: 's1', name: 'kb_fruit.json', filePath: json, itemCount: 2 });
    engine.loadKnowledgeBaseFromString.mockResolvedValue(2);
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(2);
    expect(km.knowledgeSlots[0].compat).toMatchObject({ kbModel: 'Xenova/multilingual-e5-small', kbDimension: 2 });
    expect(km.knowledgeSlots[0].version).toEqual({ knowledgeVersion: '1.2.0', generatorVersion: '0.3.17' });
  });

  it('readStrippedKnowledgeItems reads v3 without vectors', async () => {
    const json = writeJson('kb_fruit.json', v3Inline());
    const items = await km.readStrippedKnowledgeItems(json);
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual(expectedC1);
  });
});

describe('readSlotIdentity', () => {
  it('reads the lexicon @id and the source names of a v3 file', () => {
    const p: any = v3Inline();
    p.lexicon = { ...(p.lexicon || {}), '@id': 'fruit-ja' };
    p.sources = [{ id: 'src-a', role: 'material', name: 'Source A' }, { id: 'src-b', role: 'reference' }, null];
    expect(km.readSlotIdentity(p)).toEqual({ lexiconId: 'fruit-ja', sourceNames: { 'src-a': 'Source A' } });
  });

  it('gives nothing for files that state neither (v2 and older, arrays)', () => {
    expect(km.readSlotIdentity({ domain: 'd', entities: [] })).toEqual({});
    expect(km.readSlotIdentity([{ id: 'a' }])).toEqual({});
    expect(km.readSlotIdentity(null)).toEqual({});
  });
});

describe('provenance of a v3 item (the source shown with a result)', () => {
  it('takes the pref label provenance, else the concept one, else the chosen definition one', () => {
    const p: any = v3Inline();
    const c = p.concepts[0];
    for (const l of c.labels || []) delete l.provenance;
    c.provenance = { sourceId: 'concept-src' };
    c.definition = [{ gloss: 'g', provenance: { sourceId: 'def-src' } }];
    expect(km.normalizeKbPayload(p).items[0].provenance).toEqual({ sourceId: 'concept-src' });
    delete c.provenance;
    expect(km.normalizeKbPayload(p).items[0].provenance).toEqual({ sourceId: 'def-src' });
    for (const l of c.labels) l.provenance = { sourceId: 'label-src' };
    expect(km.normalizeKbPayload(p).items[0].provenance).toEqual({ sourceId: 'label-src' });
  });
});
