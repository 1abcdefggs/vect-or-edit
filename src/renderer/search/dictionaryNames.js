// The names of the loaded dictionaries, for the places that say where a word comes from.
// WHY its own module: dictionary.js imports the result list, so the list cannot import dictionary.js back

// The domain of each loaded dictionary, read once from its header and kept by slot id ('' when unknown)
export const slotDomainCache = new Map();

let slotsById = new Map();

/** Keeps the loaded dictionaries (the slots of the semantic state), pushed by dictionary.js after each state read */
export function setNamedSlots(slots) {
  slotsById = new Map(slots.map((slot) => [slot.id, slot]));
}

/** The name the sidebar's dictionary card shows for a slot: the domain of its header, else its name ('' when unknown) */
export function dictionaryDisplayName(slotId) {
  return slotDomainCache.get(slotId) || slotsById.get(slotId)?.name || '';
}

/**
 * The dictionary of a result card: the shared name, and the file name for the tooltip.
 * WHY the file name in the text only when two loaded dictionaries share a name: else the cards could not tell them apart
 */
export function dictionaryLabel(slotId, fallback) {
  const name = dictionaryDisplayName(slotId) || fallback;
  const slot = slotsById.get(slotId);
  const file = (slot?.filePath || '').split(/[\\/]/).pop() || fallback;
  const shared = slot && [...slotsById.keys()].some((id) => id !== slotId && dictionaryDisplayName(id) === name);
  return { text: shared ? `${name} (${file})` : name, file };
}
