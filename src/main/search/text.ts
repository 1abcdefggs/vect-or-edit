// Words of a text, their stems, and the dictionary forms a written word can stand for.

import { UNSPACED } from '../../shared/words';

// WHY lazy: only texts in a script without spaces need it
let segmenter: Intl.Segmenter | undefined;

export interface Word {
  /** Lower case, with a straight apostrophe */
  w: string;
  at: number;
  end: number;
}

/** The words of a text in text order */
export function words(text: string): Word[] {
  const out: Word[] = [];
  if (UNSPACED.test(text)) {
    segmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' });
    for (const s of segmenter.segment(text)) {
      if (s.isWordLike) out.push({ w: s.segment.toLowerCase(), at: s.index, end: s.index + s.segment.length });
    }
    return out;
  }
  for (const m of text.matchAll(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)) {
    out.push({ w: m[0].toLowerCase().replaceAll('’', "'"), at: m.index, end: m.index + m[0].length });
  }
  return out;
}

// WHY: words that stand in almost every definition tell nothing about the sense
const STOP = new Set(
  'the and for are was were been with from that this its his her she they them their you your our not did does have has had will would can could may might than then there which who whom what when where how all any some into out over about after before being used something someone especially usually having made one such other more most very same also'.split(' '),
);

/** WHY so simple a stem: measured on natural text, it ranks as well as looking every word up in the dictionary */
export const stem = (t: string): string =>
  t.length > 4 ? t.replace(/ies$/, 'y').replace(/(ing|ed|es|s)$/, '').replace(/e$/, '') : t.replace(/s$/, '');

/** WHY by script: a word of two characters is often a full word without spaces (肺, 心臓); there only short hiragana words are particles */
export const isStop = (w: string): boolean =>
  UNSPACED.test(w) ? w.length < 3 && /^[\u3040-\u309f]+$/.test(w) : STOP.has(w) || w.length < 3;

/** The distinct stems of a text that carry meaning */
export function bag(text: string): Set<string> {
  const out = new Set<string>();
  if (UNSPACED.test(text)) {
    for (const { w } of words(text)) {
      if (w.length > 1) out.add(w);
    }
    return out;
  }
  // WHY the distinct words first: a long document repeats its words, and stemming is the slow part
  for (const t of new Set(text.toLowerCase().match(/\p{L}{3,}/gu))) {
    if (!STOP.has(t)) out.add(stem(t));
  }
  return out;
}

/** In how many of the texts each stem stands. WHY a cache and stamps: a dictionary has a million words but few different ones; twice as fast as bag() per text */
export function stemCounts(texts: Iterable<string>): Map<string, number> {
  const stemOf = new Map<string, string>();
  const last = new Map<string, number>();
  const count = new Map<string, number>();
  let n = 0;
  const add = (s: string): void => {
    if (last.get(s) === n) return;
    last.set(s, n);
    count.set(s, (count.get(s) ?? 0) + 1);
  };
  for (const text of texts) {
    n++;
    if (UNSPACED.test(text)) {
      for (const s of bag(text)) add(s);
      continue;
    }
    for (const w of text.toLowerCase().match(/\p{L}{3,}/gu) ?? []) {
      let s = stemOf.get(w);
      if (s === undefined) stemOf.set(w, (s = STOP.has(w) ? '' : stem(w)));
      if (s) add(s);
    }
  }
  return count;
}

/** One key for the spellings that differ in case, spaces, hyphens and apostrophes only */
export function keyOf(s: string): string {
  const key = s.trim().toLowerCase().replaceAll('’', "'");
  // WHY the test first: most words of a dictionary have no space, and replacing is the slow part of indexing
  return /[\s_]/.test(key) ? key.replace(/[\s_]+/g, ' ') : key;
}

export type EndingPartOfSpeech = 'n' | 'v' | 'a';

// English endings by part of speech (a = adjective or adverb) as [ending, replacement]. WHY by part of speech: "-ing" must not find a noun
const ENDINGS: [EndingPartOfSpeech, [string, string][]][] = [
  ['n', [['s', ''], ['ses', 's'], ['xes', 'x'], ['zes', 'z'], ['ches', 'ch'], ['shes', 'sh'], ['ies', 'y'], ['men', 'man'], ["'s", ''], ["s'", 's']]],
  ['v', [['s', ''], ['ies', 'y'], ['es', 'e'], ['es', ''], ['ed', 'e'], ['ed', ''], ['ied', 'y'], ['ing', 'e'], ['ing', '']]],
  ['a', [['er', ''], ['est', ''], ['er', 'e'], ['est', 'e'], ['ier', 'y'], ['iest', 'y']]],
];

/** What an English word can be an inflected form of, as [key, part of speech]. The caller keeps those the dictionary has */
export function baseForms(key: string): [string, EndingPartOfSpeech][] {
  const out: [string, EndingPartOfSpeech][] = [];
  for (const [partOfSpeech, endings] of ENDINGS) {
    for (const [end, put] of endings) {
      if (!key.endsWith(end) || key.length <= end.length + 1) continue;
      const base = key.slice(0, -end.length) + put;
      out.push([base, partOfSpeech]);
      // stopped -> stop, bigger -> big
      if (!put && partOfSpeech !== 'n' && base.length > 2 && base.at(-1) === base.at(-2)) out.push([base.slice(0, -1), partOfSpeech]);
    }
  }
  return out;
}
