/**
 * Local embedding models the app can run now (renderer side).
 * The model data lives in src/shared/embeddingRegistry.json (one source). A model is runnable only when its
 * query/passage prefixes are verified: the worker prepends the query prefix, and a wrong or missing prefix silently
 * degrades search for the prefix-trained families (e5, bge). Models without verified prefixes stay in the picker
 * catalog (src/shared/embeddingCatalog.ts) and are not offered here yet.
 * vect-or-generate/registry/facets.json still lists the generator-side embedding facets; keep modelId, dim and prefixes in sync.
 */
import { STORAGE_KEYS, DEFAULTS } from '../core/constants.js';
import { readStorage, writeStorage } from '../core/storage.js';
import { REGISTRY } from '../../shared/embeddingCatalog';

const MULTILINGUAL_FROM = 10;

export const EMBEDDING_MODELS = REGISTRY.models
  .filter(m => m.prefixes && m.dimensions)
  .map(m => ({
    id: m.id,
    dim: m.dimensions,
    sizeMB: m.sizeMB,
    language: m.languages.length >= MULTILINGUAL_FROM ? 'multilingual' : m.languages.join(', '),
    queryPrefix: m.prefixes.query,
    passagePrefix: m.prefixes.passage
  }));

// The default up to 0.3.173
const EARLIER_DEFAULT_MODEL = 'Xenova/multilingual-e5-small';

let settleModelChoice = () => {};
/** Settles once the downloaded models are listed and the choice below is made */
export const modelChoiceSettled = new Promise((resolve) => { settleModelChoice = resolve; });

/**
 * Stores the earlier default for an install that runs on it without ever having chosen: no stored choice, and its
 * files are here. WHY: dictionaries made with the earlier model would stop matching.
 * WHY also with the new default downloaded: an install that runs on that one has it stored (modelReady in searchLocalAi.js),
 * so here it was only fetched, never used. Call once the list of downloaded models is known
 */
export function keepEarlierDefaultModel(downloaded) {
  settleModelChoice();
  if (readStorage(STORAGE_KEYS.LOCAL_EMBEDDING_MODEL) || !downloaded.has(EARLIER_DEFAULT_MODEL)) return;
  try {
    writeStorage(STORAGE_KEYS.LOCAL_EMBEDDING_MODEL, EARLIER_DEFAULT_MODEL);
  } catch {
    // Storage unavailable: nothing was stored before either, and the next start decides again
  }
}

export function getEmbeddingModel(modelId) {
  return EMBEDDING_MODELS.find(m => m.id === modelId) || null;
}

export function getActiveModelId() {
  try {
    return readStorage(STORAGE_KEYS.LOCAL_EMBEDDING_MODEL) || DEFAULTS.LOCAL_EMBEDDING_MODEL;
  } catch {
    return DEFAULTS.LOCAL_EMBEDDING_MODEL;
  }
}

/** Model ids found in the model folder (main/embeddingModelStore.ts); filled by refreshDownloadedModelIds */
let downloadedIds = new Set();

/** False where there is no main process (the page in a plain browser): models stay in the browser cache there */
export function hasModelStore() {
  return typeof window !== 'undefined' && typeof window.engineAPI?.listEmbeddingModelFiles === 'function';
}

/** The list kept in localStorage, used only without a model folder */
function readBrowserList() {
  try {
    const parsed = JSON.parse(readStorage(STORAGE_KEYS.EMBEDDING_MODELS_DOWNLOADED) || '[]');
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

/** Set of model ids whose files are in the model folder, as last read from the main process. */
export function getDownloadedModelIds() {
  return new Set(downloadedIds);
}

/** Reads the model folder again. The list in localStorage is used only without a model folder: the files are the record. */
export async function refreshDownloadedModelIds() {
  if (!hasModelStore()) {
    downloadedIds = readBrowserList();
    return getDownloadedModelIds();
  }
  try {
    const ids = await window.engineAPI?.listEmbeddingModelFiles?.();
    if (Array.isArray(ids)) downloadedIds = new Set(ids);
  } catch {
    // Folder unreadable: keep the last list
  }
  return getDownloadedModelIds();
}

/** After a model loaded or downloaded: the app counts it as fetched (even when its files were placed by the user) */
export async function markModelDownloaded(modelId) {
  if (!hasModelStore()) {
    try {
      localStorage.setItem(STORAGE_KEYS.EMBEDDING_MODELS_DOWNLOADED, JSON.stringify([...readBrowserList(), modelId].filter((id, i, all) => all.indexOf(id) === i)));
    } catch {
      // Storage unavailable: the model still works, only the "downloaded" badge is lost
    }
    return refreshDownloadedModelIds();
  }
  try {
    await window.engineAPI?.markModelFetched?.(modelId);
  } catch {
    // Not marked: in a folder of the user's own it is listed only when models placed there are allowed
  }
  return refreshDownloadedModelIds();
}
