// Per-dictionary threshold and display limit. A dictionary without its own value uses the global Min and Limit.
// Stored per viewer in localStorage; every storage access is guarded, so a blocked store only loses the overrides.

const STORAGE_KEY = 'vect.slotFilters';

function readAll() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** The overrides of one dictionary: { minScore?: number (0-1), limit?: number } */
export function getSlotFilter(slotId) {
  return readAll()[slotId] || {};
}

/** Merge a patch into one dictionary's overrides; a null value removes that override */
export function setSlotFilter(slotId, patch) {
  const all = readAll();
  const current = { ...(all[slotId] || {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) delete current[key];
    else current[key] = value;
  }
  if (Object.keys(current).length === 0) delete all[slotId];
  else all[slotId] = current;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the override lasts until the app closes
  }
}

/**
 * Apply the per-dictionary overrides to a result list (items carry slotId from the main process).
 * Results from a dictionary without overrides keep the global minScore (0-1); the limit is per dictionary.
 */
export function applySlotFilters(results, globalMinScore) {
  const all = readAll();
  const shownPerSlot = new Map();
  const kept = [];
  for (const r of results) {
    const f = r.slotId != null ? all[r.slotId] || {} : {};
    const minScore = typeof f.minScore === 'number' ? f.minScore : globalMinScore;
    if ((r.score || 0) < minScore) continue;
    if (r.slotId != null && typeof f.limit === 'number') {
      const shown = shownPerSlot.get(r.slotId) || 0;
      if (shown >= f.limit) continue;
      shownPerSlot.set(r.slotId, shown + 1);
    }
    kept.push(r);
  }
  return kept;
}
