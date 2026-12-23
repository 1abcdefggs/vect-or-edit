import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getSlotFilter, setSlotFilter } from '../slotFilters.js';
import {
  dictionaryKey, dictionarySettings, getDictionaryWeight, hasDictionaryWeight, loadedDictionarySignature, setDictionaryWeight, setWeightSlots,
  WEIGHT_DEFAULT,
} from '../dictionaryWeights.js';

const slotA = { id: 's1', name: 'kb_a.json', lexiconId: 'lex-a', itemCount: 3, compat: { state: 'ok' } };
const slotB = { id: 's2', name: 'kb_b.json', filePath: 'C:\\Dicts\\kb_b.json', itemCount: 2, compat: { state: 'ok' } };

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  setWeightSlots([slotA, slotB]);
});

describe('per-dictionary thresholds and limits', () => {
  it('keys them by the stable dictionary key, so a re-added dictionary keeps them and a new slot does not inherit', () => {
    setSlotFilter(slotA, { minScore: 0.85, limit: 3 });
    expect(JSON.parse(localStorage.getItem('vect.slotFilters') as string)).toEqual({ 'lex:lex-a': { minScore: 0.85, limit: 3 } });
    // Removed and added again: a new slot id, the same lexicon
    const again = { ...slotA, id: 's9' };
    setWeightSlots([again, slotB]);
    expect(getSlotFilter(again)).toEqual({ minScore: 0.85, limit: 3 });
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
    setWeightSlots([slotA, slotB]);
    expect(JSON.parse(localStorage.getItem('vect.slotFilters') as string)).toEqual(stored);
  });

  it('keeps a value already stored under the stable key when migrating', () => {
    localStorage.setItem('vect.slotFilters', JSON.stringify({ s1: { minScore: 0.9 }, 'lex:lex-a': { minScore: 0.6 } }));
    setWeightSlots([slotA]);
    expect(getSlotFilter(slotA)).toEqual({ minScore: 0.6 });
    expect('s1' in JSON.parse(localStorage.getItem('vect.slotFilters') as string)).toBe(false);
  });
});

describe('dictionary weights', () => {
  it('keys a weight by lexicon @id, else by file path, else by file name', () => {
    expect(dictionaryKey(slotA)).toBe('lex:lex-a');
    expect(dictionaryKey(slotB)).toBe('path:c:/dicts/kb_b.json');
    expect(dictionaryKey({ name: 'kb_x.json' })).toBe('file:kb_x.json');
    expect(dictionaryKey({})).toBeNull();
  });

  it('stores weights in 0.1-10 and clears empty or out-of-range values', () => {
    expect(getDictionaryWeight(slotA)).toBe(WEIGHT_DEFAULT);
    expect(setDictionaryWeight(slotA, '2.34')).toBe(2.3);
    expect(hasDictionaryWeight(slotA)).toBe(true);
    expect(getDictionaryWeight({ ...slotA, id: 'other' })).toBe(2.3);
    expect(setDictionaryWeight(slotA, '')).toBe(WEIGHT_DEFAULT);
    expect(setDictionaryWeight(slotA, 11)).toBe(WEIGHT_DEFAULT);
    expect(setDictionaryWeight(slotA, 0)).toBe(WEIGHT_DEFAULT);
    expect(hasDictionaryWeight(slotA)).toBe(false);
  });
});

describe('what a search request says about the dictionaries', () => {
  it('sends only the values the user set, by slot id', () => {
    expect(dictionarySettings()).toEqual({});
    setDictionaryWeight(slotB, 3);
    setSlotFilter(slotA, { minScore: 0.85, limit: 3 });
    expect(dictionarySettings()).toEqual({ s1: { minSimilarity: 0.85, limit: 3 }, s2: { weight: 3 } });
  });

  it('has a signature that follows what is loaded', () => {
    const before = loadedDictionarySignature();
    setWeightSlots([slotA, { ...slotB, itemCount: 0 }]);
    expect(loadedDictionarySignature()).not.toBe(before);
  });
});
