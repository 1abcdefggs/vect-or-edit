/**
 * The similarity threshold the user types (percent). Empty means automatic, which is the default.
 */
import { STORAGE_KEYS } from '../core/constants.js';
import { readStorage, writeStorage, removeStorage } from '../core/storage.js';

/** The typed percent as 0-1; null (automatic) when empty or not a positive number */
export function parseMinScore(value) {
  const pct = parseFloat(value);
  return Number.isFinite(pct) && pct > 0 ? Math.min(pct, 100) / 100 : null;
}

/**
 * Once: a stored 70 is the default of earlier builds, which stored it when either search field was touched, so nobody
 * chose it. True when something was written, so the caller can save the settings.
 */
export function migrateStoredMinScore() {
  if (readStorage(STORAGE_KEYS.MIN_SCORE_AUTO)) return false;
  if (readStorage(STORAGE_KEYS.MIN_SCORE_PCT) === '70') removeStorage(STORAGE_KEYS.MIN_SCORE_PCT);
  writeStorage(STORAGE_KEYS.MIN_SCORE_AUTO, 'on');
  return true;
}
