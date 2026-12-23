import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getActiveModelId, getEmbeddingModel, keepEarlierDefaultModel } from '../embeddingModels.js';
import { DEFAULTS, STORAGE_KEYS } from '../../core/constants.js';

const E5 = 'Xenova/multilingual-e5-small';
const MINILM = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
});

describe('the default embedding model', () => {
  it('is the multilingual MiniLM, and the app can run it', () => {
    expect(DEFAULTS.LOCAL_EMBEDDING_MODEL).toBe(MINILM);
    expect(getEmbeddingModel(MINILM)).not.toBeNull();
  });

  it('is what a new install gets, with nothing stored', () => {
    keepEarlierDefaultModel(new Set());
    expect(store.size).toBe(0);
    expect(getActiveModelId()).toBe(MINILM);
  });

  it('gives way to e5 where e5 is downloaded and nothing was chosen', () => {
    keepEarlierDefaultModel(new Set([E5]));
    expect(store.get(STORAGE_KEYS.LOCAL_EMBEDDING_MODEL)).toBe(E5);
    expect(getActiveModelId()).toBe(E5);
  });

  it('leaves a stored choice as it is', () => {
    store.set(STORAGE_KEYS.LOCAL_EMBEDDING_MODEL, 'Xenova/bge-m3');
    keepEarlierDefaultModel(new Set([E5]));
    expect(getActiveModelId()).toBe('Xenova/bge-m3');
  });

  it('keeps an install on e5 also when the new default was downloaded but never used', () => {
    keepEarlierDefaultModel(new Set([E5, MINILM]));
    expect(getActiveModelId()).toBe(E5);
  });

  it('keeps an install on the new default it has used when e5 is downloaded later', () => {
    // What modelReady stores when the model becomes ready
    store.set(STORAGE_KEYS.LOCAL_EMBEDDING_MODEL, MINILM);
    keepEarlierDefaultModel(new Set([E5, MINILM]));
    expect(getActiveModelId()).toBe(MINILM);
  });
});
