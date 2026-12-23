// From a selection to the signals of the dictionary's concepts. No model, no engine: the similarities come in as numbers.
import type { Lexicon } from './lexicon';
import { bag, isStop, stem, words } from './text';

export type Layer = 'L1' | 'L2' | 'L3' | 'L4' | 'L5' | 'L6' | 'L7' | 'L8' | 'L9';
export type Signals = Record<string, number>;

/** WHY: a layer weight multiplies the signals of its layer */
export const LAYER: Record<string, Layer> = {
  capital: 'L1',
  covered: 'L1',
  inflected: 'L2',
  partOfSpeech: 'L3',
  order: 'L4',
  ownSentence: 'L4',
  ownDocument: 'L4',
  meaning: 'L4',
  taxonomy: 'L5',
  similarity: 'L6',
  relations: 'L8',
  links: 'L8',
};

// WHY 600: lists and tables have no sentence end, so the sentence is cut at this many characters on each side
const MAX_SENTENCE_SIDE = 600;
// WHY 10: brings the sum of rare words to the size of the other signals
const OVERLAP_SCALE = 10;
// WHY 20: a long list of linked names overlaps by chance, so it counts less from about this size
const LINKED_BAG_SIZE = 20;
// Words of the selection whose senses are weighed, the rarest first. WHY: a page has hundreds, and only a few results are shown
const MAX_SPANS = 60;
// WHY four: longer names are rare, and each length costs a lookup for every word
const MAX_SPAN_WORDS = 4;
// WHY 0.1: a word that stands in every concept still is a part of the selection
const MIN_WORD_WEIGHT = 0.1;
// WHY -6: below it a sense is equally unlikely; a word with very many senses must not sink for its number alone
const MIN_MEANING = -6;
// WHY 0.05: the usual standard deviation of the similarities of an embedding model
const TYPICAL_SPREAD = 0.05;
// WHY 200: so many similarities weigh as much as the typical value; a dictionary of ten concepts says little about the spread
const SPREAD_TRUST = 200;

export interface Place {
  sentence: string;
  at: number;
  end: number;
}

/** The sentence that holds the selection */
export function sentenceAround(before: string, text: string, after: string): Place {
  const b = before.slice(-MAX_SENTENCE_SIDE);
  const a = after.slice(0, MAX_SENTENCE_SIDE);
  const last = [...b.matchAll(/[.!?。！？]["'”’)\]]*\s+|[。！？\n]/g)].at(-1);
  const from = last ? last.index + last[0].length : 0;
  const m = /[.!?]["'”’)\]]*(?=\s|$)|[。！？]|(?=\n)/.exec(a);
  const head = b.slice(from).trimStart();
  const sentence = head + text + a.slice(0, m ? m.index + m[0].length : a.length);
  return { sentence, at: head.length, end: head.length + text.length };
}

/** The share of a concept's stems that stand in the context, rare stems counting more */
function overlap(L: Lexicon, context: Set<string>, own: Set<string>, skip: Set<string>): number {
  let sum = 0;
  for (const t of own) {
    if (context.has(t) && !skip.has(t)) sum += L.idf(t);
  }
  return sum / OVERLAP_SCALE;
}

export interface SenseSignals {
  sense: number;
  item: number;
  f: Signals;
}

/** The signals of every sense the selected word can have. far: bag(document), made once by the caller */
export function senseSignals(L: Lexicon, { sentence, at, end }: Place, far: Set<string> = bag(sentence)): SenseSignals[] {
  const selected = sentence.slice(at, end);
  const found = L.lookup(selected);
  if (!found.length) return [];
  const skip = new Set([...bag(selected), ...found.map(({ sense }) => stem(L.senses[sense].word.toLowerCase()))]);
  const near = bag(sentence);
  // WHY at > 0: the first word of a sentence always has a capital
  const capital = at > 0 && /^\p{Lu}/u.test(selected);
  // WHY kept by model: a dictionary of two languages has two, and each is asked once
  const tagged = new Map<object, { tags: Record<string, number>; best: number }>();
  return found.map(({ sense, inflected }) => {
    const s = L.senses[sense];
    let pos = tagged.get(s.tagger);
    if (!pos) {
      const tags = s.tagger.at(sentence, at, end);
      tagged.set(s.tagger, (pos = { tags, best: Math.max(...Object.values(tags)) }));
    }
    const b = L.bagsOf(s.item);
    const f: Signals = {
      order: -Math.log(1 + s.order),
      // WHY `best` for a concept without a part of speech: nothing says that it does not fit
      partOfSpeech: pos.tags[s.tag] ?? pos.best,
      inflected,
      capital: capital ? Number(s.word === selected) - Number(/^\p{Ll}/u.test(s.word)) : 0,
      ownSentence: overlap(L, near, b.own, skip),
      ownDocument: overlap(L, far, b.own, skip),
      taxonomy: overlap(L, far, b.taxonomy, skip) / Math.sqrt(1 + b.taxonomy.size / LINKED_BAG_SIZE),
      relations: overlap(L, far, b.relations, skip) / Math.sqrt(1 + b.relations.size / LINKED_BAG_SIZE),
      links: Math.log(1 + L.linkedOf(s.item).count),
    };
    return { sense, item: s.item, f };
  });
}

/**
 * Mean and standard deviation of the similarities over all dictionaries.
 * WHY z = (similarity - mean) / sd: then one set of weights fits every model (measured: 0.1 to 0.4 points lost with the weights of another model)
 */
export function spreadOf(
  similarities: Iterable<{ count: number; mean: number; sd: number }>,
  typical: number = TYPICAL_SPREAD,
): { mean: number; sd: number } | null {
  let n = 0;
  let sum = 0;
  let squares = 0;
  for (const s of similarities) {
    n += s.count;
    sum += s.count * s.mean;
    squares += s.count * (s.sd ** 2 + s.mean ** 2);
  }
  if (!n) return null;
  const mean = sum / n;
  const variance = Math.max(0, squares / n - mean * mean);
  return { mean, sd: Math.sqrt((n * variance + SPREAD_TRUST * typical ** 2) / (n + SPREAD_TRUST)) };
}

/** Sum of weight x signal, in total and by layer */
export function score(f: Signals, weights: Signals, factor: Partial<Record<Layer, number>> = {}): { total: number; layers: Partial<Record<Layer, number>> } {
  const layers: Partial<Record<Layer, number>> = {};
  let total = 0;
  for (const k in weights) {
    const layer = LAYER[k];
    const v = weights[k] * (f[k] ?? 0) * (factor[layer] ?? 1);
    if (!v) continue;
    layers[layer] = (layers[layer] ?? 0) + v;
    total += v;
  }
  return { total, layers };
}

/** ln( exp(s) / sum of exp(s) ) */
export function logShares(scores: number[]): number[] {
  const max = scores.reduce((a, s) => Math.max(a, s), -Infinity);
  const z = max + Math.log(scores.reduce((a, s) => a + Math.exp(s - max), 0));
  return scores.map((s) => s - z);
}

export interface Named {
  /** Share (0-1) of the selection's rare words */
  covered: number;
  /** ln P(this sense of that word) */
  meaning: number;
  /** The written form of that word, as the dictionary spells it */
  word: string;
}

/** The words of a longer selection that the dictionary has, by concept */
export function named(L: Lexicon, text: string, weights: Signals): Map<number, Named> {
  const T = words(text);
  const w = T.map((t) => (isStop(t.w) ? 0 : Math.max(MIN_WORD_WEIGHT, L.idf(stem(t.w)))));
  const mass = w.reduce((a, b) => a + b, 0) || 1;
  const spans: { at: number; end: number; covered: number }[] = [];
  for (let i = 0; i < T.length; i++) {
    let sum = 0;
    for (let l = 0; l < MAX_SPAN_WORDS && i + l < T.length; l++) {
      sum += w[i + l];
      if (sum && L.has(text.slice(T[i].at, T[i + l].end))) spans.push({ at: T[i].at, end: T[i + l].end, covered: sum / mass });
    }
  }
  const far = bag(text);
  const out = new Map<number, Named>();
  for (const { at, end, covered } of spans.sort((a, b) => b.covered - a.covered || a.at - b.at).slice(0, MAX_SPANS)) {
    const senses = senseSignals(L, sentenceAround(text.slice(0, at), text.slice(at, end), text.slice(end)), far);
    const p = logShares(senses.map((x) => score(x.f, weights).total));
    senses.forEach((x, k) => {
      const old = out.get(x.item);
      const meaning = Math.max(MIN_MEANING, p[k]);
      if (!old || covered > old.covered || (covered === old.covered && meaning > old.meaning)) out.set(x.item, { covered, meaning, word: L.senses[x.sense].word });
    });
  }
  return out;
}
