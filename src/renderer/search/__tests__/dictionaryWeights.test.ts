import { describe, it, expect, beforeEach, vi } from 'vitest';
import { applySlotFilters, getSlotFilter, setSlotFilter, slotIdOf } from '../slotFilters.js';
import {
  filterAndRank, dictionaryKey, getDictionaryWeight, hasDictionaryWeight, rankWithWeights, setDictionaryWeight, setWeightSlots, WEIGHT_DEFAULT,
} from '../dictionaryWeights.js';

// The engine returns { idx, score, id, metadata }; the main process put slotId among the item fields, so it is in metadata
const hit = (id: string, score: number, slotId: string, extra: Record<string, unknown> = {}) => ({ id, score, metadata: { name: id, slotId, ...extra } });

const slotA = { id: 's1', name: 'kb_a.json', lexiconId: 'lex-a', compat: { state: 'ok' }, sourceNames: { wd: 'Wikidata' } };
const slotB = { id: 's2', name: 'kb_b.json', filePath: 'C:\\Dicts\\kb_b.json', compat: { state: 'ok' } };
const slotOut = { id: 's3', name: 'kb_c.json', compat: { state: 'excluded' } };

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  setWeightSlots([slotA, slotB, slotOut]);
});

describe('slotIdOf and applySlotFilters (thresholds and limits on the raw similarity)', () => {
  it('finds the slot id in metadata, where vector hits carry it, and at the top level', () => {
    expect(slotIdOf(hit('x', 0.9, 's1'))).toBe('s1');
    expect(slotIdOf({ slotId: 's2', score: 1 })).toBe('s2');
    expect(slotIdOf({ score: 0.99, insertText: 'ai' })).toBeNull();
  });

  it('applies a per-dictionary threshold to vector hits', () => {
    setSlotFilter(slotA, { minScore: 0.85 });
    const kept = applySlotFilters([hit('a1', 0.9, 's1'), hit('a2', 0.8, 's1'), hit('b1', 0.8, 's2')], 0.7);
    expect(kept.map((r: any) => r.id)).toEqual(['a1', 'b1']);
  });

  it('keys thresholds by the stable dictionary key, so a re-added dictionary keeps them and a new slot does not inherit', () => {
    setSlotFilter(slotA, { minScore: 0.85, limit: 3 });
    expect(JSON.parse(localStorage.getItem('vect.slotFilters') as string)).toEqual({ 'lex:lex-a': { minScore: 0.85, limit: 3 } });
    // Removed and added again: a new slot id, the same lexicon
    const again = { ...slotA, id: 's9' };
    setWeightSlots([again, slotB]);
    expect(getSlotFilter(again)).toEqual({ minScore: 0.85, limit: 3 });
    expect(applySlotFilters([hit('a', 0.8, 's9'), hit('b', 0.8, 's2')], 0.7).map((r: any) => r.id)).toEqual(['b']);
    // A different dictionary in a new slot does not inherit
    expect(getSlotFilter({ id: 's10', name: 'kb_new.json', lexiconId: 'lex-new' })).toEqual({});
  });

  it('moves old slot-id values to the stable key once and drops the old key', () => {
    localStorage.setItem('vect.slotFilters', JSON.stringify({ s1: { minScore: 0.9 }, s2: { limit: 2 }, gone: { limit: 1 } }));
    setWeightSlots([slotA, slotB]);
    const stored = JSON.parse(localStorage.getItem('vect.slotFilters') as string);
    expect(stored['lex:lex-a']).toEqual({ minScore: 0.9 });
    expect(stored['path:c:/dicts/kb_b.json']).toEqual({ limit: 2 });
    expect('s1' in stored).toBe(false);
    expect('s2' in stored).toBe(false);
    // An id of a dictionary not loaded now is left alone
    expect(stored.gone).toEqual({ limit: 1 });
    // A second run changes nothing
    setWeightSlots([slotA, slotB]);
    expect(JSON.parse(localStorage.getItem('vect.slotFilters') as string)).toEqual(stored);
  });

  it('keeps a value already stored under the stable key when migrating', () => {
    localStorage.setItem('vect.slotFilters', JSON.stringify({ s1: { minScore: 0.9 }, 'lex:lex-a': { minScore: 0.6 } }));
    setWeightSlots([slotA]);
    expect(getSlotFilter(slotA)).toEqual({ minScore: 0.6 });
    expect('s1' in JSON.parse(localStorage.getItem('vect.slotFilters') as string)).toBe(false);
  });

  it('keeps only the first N dictionary results by raw similarity and leaves other results in place', () => {
    const ai = { score: 0.99, insertText: 'ai' };
    const list = [ai, hit('a', 0.8, 's1'), hit('b', 0.95, 's2'), hit('c', 0.9, 's1')];
    expect(applySlotFilters(list, 0.5, 2).map((r: any) => r.id ?? 'ai')).toEqual(['ai', 'b', 'c']);
    expect(applySlotFilters(list, 0.5).length).toBe(4);
  });
});

describe('dictionary weights', () => {
  it('keys a weight by lexicon @id, else by file path, else by file name', () => {
    expect(dictionaryKey(slotA)).toBe('lex:lex-a');
    expect(dictionaryKey(slotB)).toBe('path:c:/dicts/kb_b.json');
    expect(dictionaryKey({ ...slotB, filePath: 'D:\\Other\\kb_b.json' })).not.toBe(dictionaryKey(slotB));
    expect(dictionaryKey({ name: 'kb_x.json' })).toBe('file:kb_x.json');
    expect(dictionaryKey({})).toBeNull();
  });

  it('stores weights in 0.1-10 and clears empty or out-of-range values', () => {
    expect(getDictionaryWeight(slotA)).toBe(WEIGHT_DEFAULT);
    expect(setDictionaryWeight(slotA, '2.34')).toBe(2.3);
    expect(hasDictionaryWeight(slotA)).toBe(true);
    // The same dictionary loaded again gets a new slot id; the weight follows the lexicon
    expect(getDictionaryWeight({ ...slotA, id: 'other' })).toBe(2.3);
    expect(setDictionaryWeight(slotA, '')).toBe(WEIGHT_DEFAULT);
    expect(setDictionaryWeight(slotA, 11)).toBe(WEIGHT_DEFAULT);
    expect(setDictionaryWeight(slotA, 0)).toBe(WEIGHT_DEFAULT);
    expect(hasDictionaryWeight(slotA)).toBe(false);
  });

  it('with the default weights keeps the raw order (each share is 1/2)', () => {
    const list = [hit('a', 0.9, 's1'), hit('b', 0.8, 's2'), hit('c', 0.7, 's1')];
    const out = rankWithWeights(list);
    expect(out.map((r: any) => r.id)).toEqual(['a', 'b', 'c']);
    // D_on = s1 and s2 (s3 is excluded): each share is 1/2
    expect(out[0].breakdown).toMatchObject({ raw: 0.9, weight: 1, share: 0.5, rankBefore: 1, rankAfter: 1, dictionary: 'kb_a.json' });
    expect(out[0].breakdown.score).toBeCloseTo(0.45);
    expect(out[0].breakdown.margin).toBeCloseTo(0.05);
    expect(out[1].breakdown.margin).toBeNull();
  });

  it('changes the order only, never the set, and normalizes the weights to sum 1 over D_on', () => {
    setDictionaryWeight(slotB, 3);
    const list = [hit('a', 0.9, 's1'), hit('b', 0.8, 's2'), hit('c', 0.7, 's1')];
    const out = rankWithWeights(list);
    expect(out.map((r: any) => r.id)).toEqual(['b', 'a', 'c']);
    expect(new Set(out.map((r: any) => r.id))).toEqual(new Set(list.map((r) => r.id)));
    const b = out[0].breakdown;
    expect(b.share).toBeCloseTo(0.75);
    expect(b.score).toBeCloseTo(0.6);
    expect(b).toMatchObject({ rankBefore: 2, rankAfter: 1 });
    expect(out[1].breakdown).toMatchObject({ rankBefore: 1, rankAfter: 2 });
    expect(b.margin).toBeCloseTo(0.6 - 0.225);
    // The input is not changed
    expect((list[0] as any).breakdown).toBeUndefined();
  });

  it('keeps results without a dictionary in place and names the source when the dictionary lists it', () => {
    setDictionaryWeight(slotB, 3);
    const ai = { score: 0.99, insertText: 'ai' };
    const out = rankWithWeights([ai, hit('a', 0.9, 's1', { provenance: { sourceId: 'wd' } }), hit('b', 0.8, 's2', { provenance: { sourceId: 'x' } })]);
    expect(out[0]).toBe(ai);
    expect(out.map((r: any) => r.id ?? 'ai')).toEqual(['ai', 'b', 'a']);
    expect(out[2].breakdown.source).toBe('Wikidata');
    expect(out[1].breakdown.source).toBeNull();
  });
});

describe('filterAndRank (the one path shared by the sidebar and the in-editor widget)', () => {
  it('equals applySlotFilters then rankWithWeights', () => {
    setSlotFilter(slotA, { minScore: 0.85 });
    setDictionaryWeight(slotB, 3);
    const list = [hit('a1', 0.9, 's1'), hit('a2', 0.8, 's1'), hit('b1', 0.8, 's2'), { score: 0.99, insertText: 'ai' }];
    const shared = filterAndRank(list, 0.7, 5);
    expect(shared).toEqual(rankWithWeights(applySlotFilters(list, 0.7, 5)));
    // the per-dictionary threshold dropped a2
    expect(shared.some((r: any) => r.id === 'a2')).toBe(false);
  });

  it('applies the per-dictionary limit and the global limit before the weights', () => {
    setSlotFilter(slotA, { limit: 1 });
    const out = filterAndRank([hit('a1', 0.9, 's1'), hit('a2', 0.8, 's1'), hit('b1', 0.7, 's2')], 0.5, 5);
    expect(out.map((r: any) => r.id).sort()).toEqual(['a1', 'b1']);
  });
});
