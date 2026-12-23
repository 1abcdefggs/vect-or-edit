// Which part of speech has a word at this place? Two models with the same answer shape:
// naive Bayes counted from a dictionary's own example sentences, and a logistic regression read from bytes.

// WHY these four: noun, verb, adjective, adverb, in the order of the trained model's weights
export const TAGS = ['n', 'v', 'a', 'r'];

export interface Token {
  w: string;
  at: number;
  end: number;
}

export interface PartOfSpeechTagger {
  /** { tag: ln P(tag | place) } for the word at [at, end) of a sentence */
  at(sentence: string, at: number, end: number): Record<string, number>;
}

// WHY these endings: the English suffixes that hint at a part of speech
const ENDING = /(ing|ed|ly|s|er|est|tion|ness|ment|ity|ous|ful|al|ive|able|ize|ise)$/;
// WHY punctuation and numbers as tokens: what stands next to a word says much about its part of speech
const TOKEN = /[\p{L}]+(?:['’-][\p{L}]+)*|[.,;:!?]|\d+/gu;

export const tokens = (s: string): Token[] =>
  [...s.matchAll(TOKEN)].map((m) => ({ w: m[0].toLowerCase(), at: m.index, end: m.index + m[0].length }));

/** The features of the word at T[i..j]; the trained model was made with exactly these */
function features(T: Token[], i: number, j: number): string[] {
  const w = (k: number): string => T[k]?.w ?? (k < 0 ? '<s>' : '</s>');
  const e = (x: string): string => ENDING.exec(x)?.[1] ?? '-';
  return [
    `p1=${w(i - 1)}`,
    `p2=${w(i - 2)}|${w(i - 1)}`,
    `n1=${w(j + 1)}`,
    `pe=${e(w(i - 1))}`,
    `ne=${e(w(j + 1))}`,
    `e=${e(w(i))}`,
    `w=${w(i)}`,
    `pn=${w(i - 1)}|${w(j + 1)}`,
  ];
}

/** The first and last token of the characters [at, end) */
function span(T: Token[], at: number, end: number): [number, number] {
  const i = Math.max(0, T.findIndex((q) => q.end > at));
  let j = T.length - 1;
  while (j >= 0 && T[j].at >= end) j--;
  return [i, Math.max(i, j)];
}

/** Scores to natural logarithms of probabilities, by tag */
function logProbabilities(tags: string[], scores: number[]): Record<string, number> {
  const max = Math.max(...scores);
  const z = max + Math.log(scores.reduce((a, x) => a + Math.exp(x - max), 0));
  return Object.fromEntries(tags.map((t, k) => [t, scores[k] - z]));
}

export class CountedPartOfSpeech implements PartOfSpeechTagger {
  private readonly total = new Float64Array(TAGS.length);
  private n = 0;
  /** feature -> count by tag, then the sum */
  private readonly count = new Map<string, Uint32Array>();

  /** One example: the tokens T, the word at T[i..j], its part of speech */
  add(T: Token[], i: number, j: number, tag: string): void {
    const k = TAGS.indexOf(tag);
    if (k < 0) return;
    this.total[k]++;
    this.n++;
    for (const f of features(T, i, j)) {
      let c = this.count.get(f);
      if (!c) this.count.set(f, (c = new Uint32Array(TAGS.length + 1)));
      c[k]++;
      c[TAGS.length]++;
    }
  }

  at(sentence: string, at: number, end: number): Record<string, number> {
    const K = TAGS.length;
    if (!this.n) return Object.fromEntries(TAGS.map((t) => [t, 0]));
    const T = tokens(sentence);
    const [i, j] = span(T, at, end);
    const prior = TAGS.map((_, k) => (this.total[k] + 1) / (this.n + K));
    const scores = prior.map((p) => Math.log(p));
    for (const f of T.length ? features(T, i, j) : []) {
      const c = this.count.get(f);
      if (!c) continue;
      // WHY a stronger prior for pairs of words: they are seen less often
      const strength = f.startsWith('p2') || f.startsWith('pn') ? 2 : 1;
      for (let k = 0; k < K; k++) scores[k] += Math.log((c[k] + strength * prior[k]) / (c[K] + strength) / prior[k]);
    }
    return logProbabilities(TAGS, scores);
  }
}

/** 32-bit FNV-1a of a feature. WHY hashes: the model file then holds no words */
function hash(f: string): number {
  let h = 2166136261;
  for (let i = 0; i < f.length; i++) {
    h ^= f.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Logistic regression trained on SemCor: the number of features, a scale, the sorted hashes, then four 8-bit weights for each.
 * More often right than the counted model (97 % against 93 %).
 */
export class TrainedPartOfSpeech implements PartOfSpeechTagger {
  private readonly scale: number;
  private readonly keys: Uint32Array;
  private readonly weights: Int8Array;

  constructor(bytes: Uint8Array) {
    // WHY a copy: the bytes can start anywhere in their buffer, and 32-bit views need an aligned start
    const buffer = new Uint8Array(bytes).buffer;
    const [n] = new Uint32Array(buffer, 0, 1);
    [this.scale] = new Float32Array(buffer, 4, 1);
    this.keys = new Uint32Array(buffer, 8, n);
    this.weights = new Int8Array(buffer, 8 + 4 * n, TAGS.length * n);
  }

  private find(h: number): number {
    let low = 0;
    let high = this.keys.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (this.keys[middle] === h) return middle;
      if (this.keys[middle] < h) low = middle + 1;
      else high = middle - 1;
    }
    return -1;
  }

  at(sentence: string, at: number, end: number): Record<string, number> {
    const T = tokens(sentence);
    const [i, j] = span(T, at, end);
    const scores = TAGS.map(() => 0);
    for (const f of T.length ? features(T, i, j) : []) {
      const k = this.find(hash(f));
      if (k < 0) continue;
      for (let t = 0; t < scores.length; t++) scores[t] += this.weights[k * TAGS.length + t] * this.scale;
    }
    return logProbabilities(TAGS, scores);
  }
}
