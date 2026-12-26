import { STORAGE_KEYS, DEFAULTS } from '../../core/constants.js';
import { readStorage, writeStorage } from '../../core/storage.js';
import { isApiKeyConfigured, SECRET_STORAGE_KEYS } from '../../core/apiKeyStore.js';
import { DRAFT_PREFIX, migrateDrafts, pendingDraftEntries } from '../../editor/io/draftStore.js';

/** The LLM is configured when a cloud provider is chosen and its key is stored. */
export function isLlmConfigured() {
  const provider = readStorage(STORAGE_KEYS.LLM_PROVIDER) || DEFAULTS.LLM_PROVIDER;
  if (provider === 'claude' || provider === 'gemini' || provider === 'openai') return isApiKeyConfigured(provider);
  return false;
}

/** The Embedding is configured when the local model is downloaded and ready. */
export function isEmbedConfigured() {
  return Boolean(window.__isLocalAiModelReady);
}

// Per-installation state that must not travel through .settings.json: a restored "setup completed" flag
// must not skip first-run setup after a reset.
// The draft mode depends on the install kind (portable copies start in memory only), so it stays on this installation too.
// The row of the right panel is how the window was left, not a setting: from the file an older state would come back at each start.
// The model list lives in config/model-cache.json (core/modelCacheStore.js), not here.
const LOCAL_ONLY_KEYS = [STORAGE_KEYS.AI_SETUP_COMPLETED, STORAGE_KEYS.DRAFT_MODE, STORAGE_KEYS.CACHED_GEMINI_MODELS, STORAGE_KEYS.SIDEBAR_ABOUT];

/** A value that is an absolute path on this PC (Windows drive or leading slash): it means nothing on another PC. */
const ABSOLUTE_PATH = /^(?:[A-Za-z]:[\\/]|\/)/;

/** True for a localStorage key that settings export and import carry (not keys, drafts or per-installation state). */
export function isTransferableSettingKey(key) {
  return !SECRET_STORAGE_KEYS.includes(key) && !LOCAL_ONLY_KEYS.includes(key) && !key.startsWith(DRAFT_PREFIX);
}

/** The settings as one object for the export file: transferable keys only, without values that are paths on this PC. */
export function buildExportSnapshot() {
  const settings = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!isTransferableSettingKey(key)) continue;
    const value = readStorage(key);
    if (typeof value !== 'string' || ABSOLUTE_PATH.test(value)) continue;
    settings[key] = value;
  }
  return settings;
}

/**
 * Writes an imported snapshot over the current settings. A key the file does not hold keeps its value (paths on this PC
 * are not in an export, so they must stay). Returns the number written.
 */
export function applyImportedSnapshot(snapshot) {
  let written = 0;
  Object.keys(snapshot).filter(isTransferableSettingKey).forEach((key) => {
    try {
      writeStorage(key, snapshot[key]);
      written++;
    } catch (err) {
      console.warn(`[Settings] Could not import "${key}":`, err);
    }
  });
  return written;
}

export async function syncSettingsToBackend() {
  if (typeof window === 'undefined' || !window.engineAPI || !window.engineAPI.saveSettings) return;

  // API keys never go to .settings.json (they are encrypted in the main process; see apiKeyStore.js)
  const settings = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (SECRET_STORAGE_KEYS.includes(key) || LOCAL_ONLY_KEYS.includes(key) || key.startsWith(DRAFT_PREFIX)) continue;
    settings[key] = readStorage(key);
  }
  // Drafts of earlier versions stay in the file only until the draft store holds them
  Object.assign(settings, pendingDraftEntries());

  await window.engineAPI.saveSettings(settings);
}

export async function loadSettingsFromBackend() {
  if (typeof window === 'undefined' || !window.engineAPI || !window.engineAPI.loadSettings) return false;
  
  const res = await window.engineAPI.loadSettings();
  if (res && res.success && res.settings && Object.keys(res.settings).length > 0) {
    const s = res.settings;
    for (const k of Object.keys(s)) {
      if (LOCAL_ONLY_KEYS.includes(k) || k.startsWith(DRAFT_PREFIX)) continue;
      try {
        writeStorage(k, s[k]);
      } catch (err) {
        // One refused key must not stop the others from being restored
        console.warn(`[Settings] Could not restore "${k}":`, err);
      }
    }
    if (await migrateDrafts(s)) await syncSettingsToBackend();
    return true; // Indicates settings were loaded and applied
  }
  // No settings file: browser storage can still hold drafts
  await migrateDrafts();
  return false;
}
