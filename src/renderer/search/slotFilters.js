// Per-dictionary threshold and display limit. A dictionary without its own value uses the global Min and Limit.
// Stored per viewer in localStorage; every storage access is guarded, so a blocked store only loses the overrides.

import { dictionaryKey } from './dictionaryKey.js';

const STORAGE_KEY = 'vect.slotFilters';

// Slot id -> stable dictionary key, for the loaded dictionaries (pushed by setFilterSlots)
let keyBySlotId = new Map();

function readAll() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(all) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the override lasts until the app closes
  }
}

// WHY the key is looked up here: results carry only the slot id; the stable key (dictionaryKey.js) comes from the slot.
// An id that is not loaded keeps its own id as the key, so nothing is lost and nothing leaks to another dictionary.
function keyOfSlotId(slotId) {
  return keyBySlotId.get(slotId) ?? String(slotId);
}

/**
 * Keep the loaded dictionaries and move values stored under an old slot id to the stable key, once: the old key is
 * dropped, and a value already stored under the stable key wins (it is newer). Old ids of dictionaries not loaded now
 * stay until they are loaded, because the store alone cannot tell them from a file not opened yet.
 */
export function setFilterSlots(slots) {
  keyBySlotId = new Map();
  for (const s of Array.isArray(slots) ? slots : []) {
    const key = s && s.id != null ? dictionaryKey(s) : null;
    if (key != null) keyBySlotId.set(s.id, key);
  }
  const all = readAll();
  let moved = false;
  for (const [slotId, key] of keyBySlotId) {
    if (slotId === key || !(slotId in all)) continue;
    if (!(key in all)) all[key] = all[slotId];
    delete all[slotId];
    moved = true;
  }
  if (moved) writeAll(all);
}

/** The overrides of one dictionary (a slot): { minScore?: number (0-1), limit?: number } */
export function getSlotFilter(slot) {
  const key = dictionaryKey(slot);
  return (key != null && readAll()[key]) || {};
}

/** Merge a patch into one dictionary's overrides; a null value removes that override */
export function setSlotFilter(slot, patch) {
  const key = dictionaryKey(slot);
  if (key == null) return;
  const all = readAll();
  const current = { ...(all[key] || {}) };
  for (const [k, value] of Object.entries(patch)) {
    if (value === null || value === undefined) delete current[k];
    else current[k] = value;
  }
  if (Object.keys(current).length === 0) delete all[key];
  else all[key] = current;
  writeAll(all);
}

/**
 * The dictionary a result came from. The main process tags each item with slotId before the engine loads it; the engine
 * returns the item fields under `metadata` ({ idx, score, id, metadata }), so a vector hit carries it there, while other
 * lists may carry it at the top level. Null when the result has no dictionary (text matches, AI suggestions).
 */
export function slotIdOf(r) {
  const id = r?.slotId ?? r?.metadata?.slotId;
  return id == null ? null : id;
}

/**
 * Apply the thresholds and the result limits to a result list (04-04 L10-1: both act on the raw similarity, before any
 * weight). Results from a dictionary without overrides keep the global minScore (0-1); the per-dictionary limit counts
 * per dictionary. globalLimit (optional) keeps the first N dictionary results by raw similarity; results without a
 * dictionary are not counted and keep their place.
 */
export function applySlotFilters(results, globalMinScore, globalLimit) {
  const all = readAll();
  const shownPerSlot = new Map();
  const kept = [];
  for (const r of results) {
    const slotId = slotIdOf(r);
    const f = slotId != null ? all[keyOfSlotId(slotId)] || {} : {};
    const minScore = typeof f.minScore === 'number' ? f.minScore : globalMinScore;
    if ((r.score || 0) < minScore) continue;
    if (slotId != null && typeof f.limit === 'number') {
      const shown = shownPerSlot.get(slotId) || 0;
      if (shown >= f.limit) continue;
      shownPerSlot.set(slotId, shown + 1);
    }
    kept.push(r);
  }
  if (typeof globalLimit !== 'number' || !(globalLimit > 0)) return kept;
  // The top N by raw similarity, whatever order the list came in; ties keep the list order
  const ranked = kept
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => slotIdOf(r) != null)
    .sort((a, b) => (b.r.score || 0) - (a.r.score || 0) || a.i - b.i);
  const inLimit = new Set(ranked.slice(0, Math.floor(globalLimit)).map(({ r }) => r));
  return kept.filter((r) => slotIdOf(r) == null || inLimit.has(r));
}
