// The stable identity of a dictionary on the user side, shared by the weights (dictionaryWeights.js) and the per-dictionary
// threshold and limit (slotFilters.js).
//
// WHY this key and not the slot id: a slot id is made again every time a file is loaded, so values keyed by it were lost
// when a dictionary was removed and added again, and a new slot could inherit another one's values. WHY not a content
// hash: the slot does not carry one, and a hash would drop the values on every edit of the file. The lexicon @id (the
// package/manifest identity of the dictionary) is stated by the file itself and survives a move or an edit, so it comes
// first; the normalized full path is the fallback for files without an id. Revisit if slots gain a content hash or a
// package id.

/**
 * lex:<lexicon @id>, else path:<full file path> (lower case, forward slashes, so files of the same name in other folders
 * keep their own values), else file:<file name>; null when none is known
 */
export function dictionaryKey(slot) {
  if (slot?.lexiconId) return `lex:${slot.lexiconId}`;
  if (slot?.filePath) return `path:${String(slot.filePath).replace(/\\/g, '/').toLowerCase()}`;
  if (slot?.name) return `file:${slot.name}`;
  return null;
}
