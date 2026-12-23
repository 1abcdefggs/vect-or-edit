// What a word is, for the search process (which reads the words of a text) and the page (which widens a selection to them)

// WHY these ranges: kana, Han, Hangul and Thai are written without spaces between words
export const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af\u0e00-\u0eff]/;

// WHY apart from UNSPACED: the search splits half-width katakana as before; only the widening must leave it alone
const NOT_WIDENED = `${UNSPACED.source}|[\\uff66-\\uff9f]`;

// A word of a script with spaces: letters, with an apostrophe only between them, or digits.
// WHY no hyphen and no letter-digit change: "mg" in "10mg" and "diabetic" in "non-diabetic" are selected as they are meant.
// WHY \p{M}: a combining mark belongs to the letter before it
const LETTERS = `(?:(?!${NOT_WIDENED})\\p{L}\\p{M}*)+`;
const DIGITS = `(?:(?!${NOT_WIDENED})\\p{N}\\p{M}*)+`;
const SPACED_WORD = new RegExp(`${LETTERS}(?:['’]${LETTERS})*|${DIGITS}`, 'gu');

/**
 * The range [start, end) of a text, widened to whole words where an edge lies inside one.
 * WHY never across a script without spaces: there the edge of a word cannot be told from the characters
 */
export function widenToWords(text: string, start: number, end: number): { start: number; end: number } {
  const range = { start, end };
  for (const match of text.matchAll(SPACED_WORD)) {
    const from = match.index;
    const to = from + match[0].length;
    if (from < start && start < to) range.start = from;
    if (from < end && end < to) range.end = to;
  }
  return range;
}
