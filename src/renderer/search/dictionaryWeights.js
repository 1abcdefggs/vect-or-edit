// Per-dictionary weight w_d (04-04 L10-1, Q1), and what a search request says about each loaded dictionary.
//
// - A weight belongs to a dictionary (one lexicon; today one loaded file holds one lexicon, M-1 / Q1). It is stored on
//   the user side under a stable key: the lexicon @id when the file states one, else the file path. The slot id is not
//   used as the key, because a new one is made every time a file is loaded.
// - The dictionary file is never changed (L10-1: weights across packages live in the Editor settings).
// - Ranking happens in the main process; weights change the order only.

import { setFilterSlots, getSlotFilter } from './slotFilters.js';
import { dictionaryKey } from './dictionaryKey.js';

const STORAGE_KEY = 'vect.dictWeights';
export const WEIGHT_MIN = 0.1;
export const WEIGHT_MAX = 10;
export const WEIGHT_DEFAULT = 1;
export const WEIGHTS_CHANGED_EVENT = 'app:dictWeightsChanged';

// The loaded dictionaries by slot id, pushed by dictionary.js after each state read
let slotsById = new Map();

/** Keep the loaded dictionaries (the slots of the semantic state) for the next ranking */
export function setWeightSlots(slots) {
  slotsById = new Map((Array.isArray(slots) ? slots : []).filter((s) => s && s.id != null).map((s) => [s.id, s]));
  // The thresholds and limits follow the same dictionaries (and move their old slot-id keys to the stable key)
  setFilterSlots(slots);
}

export { dictionaryKey };

function readAll() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function isValidWeight(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= WEIGHT_MIN && value <= WEIGHT_MAX;
}

/** True when the user set a weight for this dictionary (an empty field means the default) */
export function hasDictionaryWeight(slot) {
  const key = dictionaryKey(slot);
  return key != null && isValidWeight(readAll()[key]);
}

/** The weight of one dictionary; the default (1.0) when none is set or the stored value is out of range */
export function getDictionaryWeight(slot) {
  const key = dictionaryKey(slot);
  const value = key != null ? readAll()[key] : undefined;
  return isValidWeight(value) ? value : WEIGHT_DEFAULT;
}

/**
 * Set or clear one dictionary's weight. null, an empty value or a value outside 0.1-10 clears it (the default applies).
 * Returns the weight in use afterwards. Announces the change so the result list is ranked again.
 */
export function setDictionaryWeight(slot, value) {
  const key = dictionaryKey(slot);
  if (key == null) return WEIGHT_DEFAULT;
  const all = readAll();
  const n = typeof value === 'string' ? (value.trim() === '' ? NaN : Number(value)) : value;
  const rounded = typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10) / 10 : NaN;
  if (isValidWeight(rounded)) all[key] = rounded;
  else delete all[key];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the weight is lost; the default applies
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(WEIGHTS_CHANGED_EVENT));
  return getDictionaryWeight(slot);
}

/** The user's own values by slot id, as a search request carries them (shared/search.ts) */
export function dictionarySettings() {
  const out = {};
  for (const [id, slot] of slotsById) {
    const { minScore, limit } = getSlotFilter(slot);
    const own = {
      ...(hasDictionaryWeight(slot) ? { weight: getDictionaryWeight(slot) } : {}),
      ...(typeof minScore === 'number' ? { minSimilarity: minScore } : {}),
      ...(typeof limit === 'number' ? { limit } : {}),
    };
    if (Object.keys(own).length > 0) out[id] = own;
  }
  return out;
}

/** Changes when a dictionary is added, removed, loaded or left out */
export function loadedDictionarySignature() {
  return [...slotsById.values()].map((s) => `${s.id}:${s.itemCount ?? 0}:${s.compat?.state ?? ''}`).join('|');
}
