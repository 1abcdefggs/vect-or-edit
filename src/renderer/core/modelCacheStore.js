/**
 * The Gemini model list fetched from the provider. It is kept in config/model-cache.json (main process), not in
 * localStorage or .settings.json: the list is large and can be fetched again.
 *
 * Read once at startup (loadCachedGeminiModels), then kept in memory so the readers stay synchronous.
 * Writes update the memory at once and save the file in the background.
 */
import { STORAGE_KEYS } from './constants.js';
import { readStorage, removeStorage } from './storage.js';

let geminiModels = [];

/** The last list known (empty when none). Synchronous; valid after loadCachedGeminiModels has run. */
export function getCachedGeminiModels() {
  return geminiModels;
}

/**
 * Reads the file at startup. An older copy in localStorage is moved into the file once, then removed from
 * localStorage, so it no longer reaches .settings.json.
 */
export async function loadCachedGeminiModels() {
  const api = window.engineAPI;
  if (!api?.readModelCache) return;
  let list = await api.readModelCache();
  const legacy = readStorage(STORAGE_KEYS.CACHED_GEMINI_MODELS);
  if (legacy) {
    try {
      const old = JSON.parse(legacy);
      if (!Array.isArray(list) && Array.isArray(old)) {
        list = old;
        await api.writeModelCache(old);
      }
    } catch (_) { /* a broken old copy is only dropped */ }
    removeStorage(STORAGE_KEYS.CACHED_GEMINI_MODELS);
  }
  geminiModels = Array.isArray(list) ? list : [];
}

/** Keeps the list in memory and saves it to the file. A failed save keeps the list for this session. */
export function saveCachedGeminiModels(models) {
  geminiModels = Array.isArray(models) ? models : [];
  window.engineAPI?.writeModelCache?.(geminiModels).catch((err) => console.warn('[ModelCache] Could not save the list:', err));
}

/** Drops the list (the API key was changed or the app was reset). */
export function clearCachedGeminiModels() {
  geminiModels = [];
  window.engineAPI?.resetModelCache?.().catch((err) => console.warn('[ModelCache] Could not remove the list:', err));
}
