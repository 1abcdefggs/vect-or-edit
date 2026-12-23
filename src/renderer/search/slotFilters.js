// Per-dictionary threshold and display limit. A dictionary without its own value uses the global Min and Limit.
// Stored per viewer in localStorage; every storage access is guarded, so a blocked store only loses the overrides.

import { dictionaryKey } from './dictionaryKey.js';

const STORAGE_KEY = 'vect.slotFilters';
export const SLOT_FILTERS_CHANGED_EVENT = 'app:slotFiltersChanged';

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
  // The search is sent again with the new value
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SLOT_FILTERS_CHANGED_EVENT));
}
