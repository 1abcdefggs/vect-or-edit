// Per-dictionary weight w_d and the score breakdown of the vector results (04-04 L10-1, L10-2, Q1).
//
// Rules this module keeps:
// - Weights change the order only. The thresholds and the result limits act on the raw similarity before this module
//   runs (slotFilters.js), so a weight never adds or removes a result (L10-1).
// - A weight belongs to a dictionary (one lexicon; today one loaded file holds one lexicon, M-1 / Q1). It is stored on
//   the user side under a stable key: the lexicon @id when the file states one, else the file path. The slot id is not
//   used as the key, because a new one is made every time a file is loaded.
// - The dictionary file is never changed (L10-1: weights across packages live in the Editor settings).
//
// WHY the formula is provisional: how weights combine with the similarity is not decided yet. Until it is, the score is
// the raw similarity times the weight normalized to sum 1 over D_on (owner decision 2026-12-19, step 5 of the combined
// inference flow): w^_d = w_d / sum of w_e over e in D_on, score = raw x w^_d. D_on is meant to be the dictionaries the
// user has switched on (G-1); that switch does not exist yet, so D_on is read as the dictionaries in the vector index
// now (compat neither excluded nor unreadable). Revisit both when the formula is decided and when G-1 is built.

import { setFilterSlots, slotIdOf, applySlotFilters } from './slotFilters.js';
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

function isInUse(slot) {
  const state = slot?.compat?.state;
  return state !== 'excluded' && state !== 'unreadable';
}

function sourceNameOf(r, slot) {
  const sourceId = r?.provenance?.sourceId ?? r?.metadata?.provenance?.sourceId;
  if (typeof sourceId !== 'string' || !sourceId) return null;
  return slot?.sourceNames?.[sourceId] ?? null;
}

/**
 * Rank the dictionary results by the weighted score and attach a breakdown to each of them. The list must already be
 * cut by the thresholds and limits (raw similarity). Results without a dictionary (AI suggestions, text matches) keep
 * their place and get no breakdown; the dictionary results are reordered among the places they held. A new array is
 * returned; the given results are not changed.
 *
 * breakdown: { raw, weight, share, score, rankBefore, rankAfter, margin, dictionary, source }
 * - raw: the similarity from the engine; share: the normalized weight w^_d; score: raw x share
 * - rankBefore / rankAfter: 1-based ranks by raw similarity and by score
 * - margin: on the first result only, its score minus the second one's (null otherwise or with one result)
 */
// The one path from engine hits to what the user sees: thresholds and limits on the raw similarity, then the weights.
// WHY one function: the sidebar and the in-editor widget must show the same set in the same order; two copies drifted
// apart before (the widget showed raw engine hits, unfiltered and unranked).
export function filterAndRank(results, globalMinScore, globalLimit) {
  return rankWithWeights(applySlotFilters(results, globalMinScore, globalLimit));
}

export function rankWithWeights(results) {
  const list = Array.isArray(results) ? results : [];
  const places = [];
  const hits = [];
  list.forEach((r, i) => {
    if (slotIdOf(r) != null) {
      places.push(i);
      hits.push({ r, i });
    }
  });
  if (hits.length === 0) return list.slice();

  // D_on: the dictionaries in the vector index now, plus any dictionary a result came from (it was in the index)
  const dOn = new Map();
  for (const slot of slotsById.values()) if (isInUse(slot)) dOn.set(slot.id, slot);
  for (const { r } of hits) {
    const id = slotIdOf(r);
    if (!dOn.has(id)) dOn.set(id, slotsById.get(id) || { id });
  }
  let total = 0;
  for (const slot of dOn.values()) total += getDictionaryWeight(slot);

  const raw = (r) => (typeof r.score === 'number' ? r.score : 0);
  const byRaw = [...hits].sort((a, b) => raw(b.r) - raw(a.r) || a.i - b.i);
  const rankBefore = new Map(byRaw.map((h, k) => [h, k + 1]));

  const scored = hits.map((h) => {
    const slot = dOn.get(slotIdOf(h.r));
    const weight = getDictionaryWeight(slot);
    const share = total > 0 ? weight / total : 0;
    return { h, slot, weight, share, score: raw(h.r) * share };
  });
  // Ties keep the raw order, so equal weights give the order of today
  scored.sort((a, b) => b.score - a.score || rankBefore.get(a.h) - rankBefore.get(b.h));

  const ranked = scored.map((s, k) => ({
    ...s.h.r,
    breakdown: {
      raw: raw(s.h.r),
      weight: s.weight,
      share: s.share,
      score: s.score,
      rankBefore: rankBefore.get(s.h),
      rankAfter: k + 1,
      margin: k === 0 && scored.length > 1 ? s.score - scored[1].score : null,
      dictionary: s.slot?.name || '',
      source: sourceNameOf(s.h.r, s.slot),
    },
  }));

  const out = list.slice();
  places.forEach((place, k) => { out[place] = ranked[k]; });
  return out;
}
