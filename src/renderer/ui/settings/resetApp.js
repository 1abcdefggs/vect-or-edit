import { STORAGE_KEYS } from '../../core/constants.js';
import { clearAllApiKeys } from '../../core/apiKeyStore.js';
import { clearAllKnowledgeSlots, resetGoalProfile } from '../../search/dictionary.js';
import { syncSettingsToBackend } from './settingsState.js';
import { removeStorage } from '../../core/storage.js';
import { clearCachedGeminiModels } from '../../core/modelCacheStore.js';

/**
 * Reset.
 *
 * full: everything goes back to the first-run state: preferences, the loaded KNOWLEDGE and guideline, the API keys,
 *       the downloaded model files in app data and the model folder choice. The first-run setup shows again.
 * dev:  the same, except what is slow to get back (the model files) or tedious to enter again: the API keys, the
 *       chosen provider and models, the loaded KNOWLEDGE and guideline, and the save folder (kept by the main
 *       process, not by these preferences). The first-run setup shows again.
 *
 * Drafts of unsaved documents (autosave_*) are never touched.
 */
const KEPT_BY_DEV_RESET = [
  STORAGE_KEYS.AI_PROVIDER,
  STORAGE_KEYS.LLM_PROVIDER,
  STORAGE_KEYS.GEMINI_MODEL,
  STORAGE_KEYS.GEMINI_FAVORITE_MODELS,
  STORAGE_KEYS.GEMINI_MODEL_LIST_COLUMNS,
  STORAGE_KEYS.CLAUDE_MODEL,
  STORAGE_KEYS.OPENAI_MODEL,
  STORAGE_KEYS.LOCAL_EMBEDDING_MODEL,
  STORAGE_KEYS.EMBEDDING_SOURCE,
  // The only record of downloaded models where there is no model folder (the page in a plain browser)
  STORAGE_KEYS.EMBEDDING_MODELS_DOWNLOADED
];

/**
 * Removes the downloaded embedding model files in app data and the model folder choice (main/embeddingModelStore.ts),
 * and the browser cache that older versions filled. A folder the user chose (layer 3) keeps its files.
 */
async function deleteModelFiles() {
  try {
    await window.engineAPI?.resetModelStore?.();
  } catch (err) {
    // The old browser cache below is still cleared
    console.warn('[Reset] Could not remove the model folder:', err);
  }
  if (typeof caches === 'undefined') return;
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.toLowerCase().includes('transformers')).map((name) => caches.delete(name)));
}

/**
 * @param {{ dev: boolean }} options
 * @returns {Promise<void>} resolves just before the window reloads
 */
export async function resetApp({ dev }) {
  if (!dev) {
    // The main process keeps the loaded slots and the guideline in memory, so a reload alone would bring them back
    await clearAllKnowledgeSlots(true);
    await resetGoalProfile();
    await clearAllApiKeys();
    // The fetched model list is a cache of the provider's answer: the first run fetches it again
    clearCachedGeminiModels();
    // Back to the default save folder, so the next start uses it
    await window.engineAPI?.resetDefaultWorkspace?.();
    await deleteModelFiles().catch((err) => console.warn('[Reset] Could not remove the model files:', err));
  }

  const keep = new Set(dev ? KEPT_BY_DEV_RESET : []);
  Object.keys(localStorage)
    .filter((key) => !key.startsWith('autosave_') && !keep.has(key))
    // Throws if storage refuses a removal: the reload below is then skipped, so a half-reset is not shown as complete
    .forEach((key) => removeStorage(key));

  // .settings.json would otherwise put the removed values back when the window reloads
  await syncSettingsToBackend();
  window.location.reload();
}
