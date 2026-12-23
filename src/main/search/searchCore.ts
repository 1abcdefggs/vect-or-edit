// The search core: dictionaries in, two ordered lists out. The model and the engine stay outside:
// prepare() says what they must compute, rank() takes their numbers.
// The only file of this folder that the app imports.
import { Lexicon, type DictionarySource, type RowMix } from './lexicon';
import { TrainedPartOfSpeech, type PartOfSpeechTagger } from './partOfSpeech';
import { LAYER, logShares, named, score, senseSignals, sentenceAround, spreadOf, type Layer, type Named, type Signals } from './rank';
import { bag, keyOf, words } from './text';
import { AUTO_MIN_Z, NAMED_WEIGHTS, SENSE_WEIGHTS, SENSE_WEIGHTS_NO_VECTOR } from './weights';

export type { DictionarySource, FlatItem, GraphEdge, RowMix, WnLexicon, WnRelation } from './lexicon';
export type { Layer } from './rank';

// WHY 10,000: a longer selection is a document, not a question
const MAX_SELECTION = 10000;
// WHY 200: far more than can be shown; it bounds the similarities the engine is asked for
const MAX_NAMED = 200;
// WHY 50: a few letters stand in thousands of words
const MAX_PARTIAL = 50;
// WHY 0.5: the middle of 0-1, where a layer weight changes nothing
const NEUTRAL_LAYER = 0.5;
// WHY 2: one letter stands in nearly every word
const MIN_PARTIAL_LENGTH = 2;

export interface Selection {
  text: string;
  /** Up to 10,000 characters of the document on each side */
  before: string;
  after: string;
}
/** One searchSpace answer of engine-v4 */
export interface Similarities {
  hits: { ref: string; sim: number }[];
  refs: (number | null)[];
  mean: number;
  sd: number;
  count: number;
}
/** The answers a ranking needs, by dictionary */
export interface Answers {
  /** For the ids of `wanted`, asked with the query */
  words: Map<string, Similarities>;
  /** The nearest concepts, asked with meaning() when there is one, else with the query */
  similar: Map<string, Similarities>;
}
/** Rows of the vector space of one dictionary, and how much each counts */
export interface WeightedRows {
  refs: string[];
  weights: number[];
}
/** What was measured for one embedding model */
export interface ModelScale {
  /** Typical standard deviation of its similarities */
  typicalSpread?: number;
  /** How much its similarity counts among the signals of a sense. WHY per model: a better model tells the senses apart better */
  similarityWeight?: number;
}
export interface RankOptions {
  limit: number;
  /** The user's own threshold on the raw similarity; null: automatic (z) */
  minSimilarity?: (dictionaryId: string) => number | null;
  perDictionaryLimit?: (dictionaryId: string) => number | undefined;
  /** 0.1-10, neutral 1 */
  dictionaryWeight?: (dictionaryId: string) => number;
  /** 0-1, neutral 0.5 */
  layerWeights?: (dictionaryId: string) => Partial<Record<Layer, number>>;
  model?: ModelScale;
}
/** What prepare() keeps for rank() */
interface Candidates {
  /** WHY: the concept numbers below hold only for the dictionary they were taken from */
  version: number;
  /** By concept: the signals of the sense that was kept, and its word */
  senses: Map<number, { f: Signals; word: string }>;
  named: Map<number, Named>;
  partial: { item: number; word: string }[];
}
export interface Prepared {
  kind: 'word' | 'text' | 'none';
  /** The text the model must embed, and which characters of it are the selection */
  embed: { text: string; from: number; to: number } | null;
  /** Dictionary -> ids whose similarity is needed whatever their rank */
  wanted: Map<string, string[]>;
  found: Map<string, Candidates>;
}
export interface Result {
  dictionaryId: string;
  id: string;
  /** WHY: the written form that matched, so the card title and the inserted text are the word the user selected, not another name of the concept */
  word: string;
  kind: 'sense' | 'named' | 'partial' | 'similar';
  probability: number | null;
  similarity: number | null;
  layers: Partial<Record<Layer, number>>;
  rankBefore: number;
  rank: number;
  margin: number | null;
}
/** One sense with every signal there is for it */
interface SenseSignalsOfItem {
  item: number;
  word: string;
  signals: Signals;
  weights: Signals;
  /** Scored with the similarity, by the weights fitted with it */
  vector: boolean;
}
interface Row {
  dictionaryId: string;
  id: string;
  word: string;
  kind: Result['kind'];
  neutral: number;
  mine: number;
  layers: Result['layers'];
  similarity: number | null;
}

export class SearchCore {
  private readonly dictionaries = new Map<string, { index: Lexicon; version: number }>();
  private readonly trained: PartOfSpeechTagger | null;
  private version = 0;

  constructor(options: { partOfSpeechModel?: Uint8Array } = {}) {
    this.trained = options.partOfSpeechModel ? new TrainedPartOfSpeech(options.partOfSpeechModel) : null;
  }

  /** Replaces a dictionary with the same id; it keeps its place in the order */
  add(id: string, dictionary: DictionarySource): Lexicon {
    const index = new Lexicon(dictionary, this.trained);
    this.dictionaries.set(id, { index, version: ++this.version });
    // WHY returned: the display fields are built from the same word index, not from a second copy
    return index;
  }

  remove(id: string): void {
    this.dictionaries.delete(id);
  }

  /** For Engine.mixRows, after the vectors of a dictionary are loaded; null without links */
  mixOf(id: string): RowMix | null {
    return this.dictionaries.get(id)?.index.mix() ?? null;
  }

  /** What the selection names, and what the model and the engine must compute for it. No model needed */
  prepare({ text, before = '', after = '' }: Selection): Prepared {
    const selected = text.trim();
    if (!selected || selected.length > MAX_SELECTION || words(selected).length === 0) {
      return { kind: 'none', embed: null, wanted: new Map(), found: new Map() };
    }
    const lead = text.length - text.trimStart().length;
    const place = sentenceAround(before + text.slice(0, lead), selected, text.slice(lead + selected.length) + after);
    const far = bag(before + text + after);
    const found = new Map<string, Candidates>();
    let isWord = false;
    for (const [id, { index, version }] of this.dictionaries) {
      const senses = new Map<number, { f: Signals; word: string }>();
      for (const s of senseSignals(index, place, far)) {
        if (!senses.has(s.item)) senses.set(s.item, { f: s.f, word: index.senses[s.sense].word });
      }
      found.set(id, { version, senses, named: new Map(), partial: [] });
      isWord ||= senses.size > 0;
    }
    if (!isWord) this.findInside(selected, found);

    const wanted = new Map<string, string[]>();
    for (const [id, { index }] of this.dictionaries) {
      const f = found.get(id)!;
      // WHY the partial ones too: the list of similar concepts leaves them out, so the engine must be asked for as many more
      wanted.set(id, [...f.senses.keys(), ...f.named.keys(), ...f.partial.map((p) => p.item)].map((i) => index.items[i].id));
    }
    const embed = isWord
      ? { text: place.sentence, from: place.at, to: place.end }
      : { text: selected, from: 0, to: selected.length };
    return { kind: isWord ? 'word' : 'text', embed, wanted, found };
  }

  /** The selection is no word of any dictionary: the words in it, else the words that contain it */
  private findInside(selected: string, found: Map<string, Candidates>): void {
    for (const [id, { index }] of this.dictionaries) {
      const all = [...named(index, selected, SENSE_WEIGHTS_NO_VECTOR)];
      all.sort((a, b) => b[1].covered - a[1].covered || b[1].meaning - a[1].meaning);
      found.get(id)!.named = new Map(all.slice(0, MAX_NAMED));
    }
    if ([...found.values()].some((f) => f.named.size > 0)) return;
    for (const [id, { index }] of this.dictionaries) found.get(id)!.partial = containing(index, selected);
  }

  /**
   * The likely meaning of the selected word: its senses as rows, weighted by their probability. Null: search with the query itself.
   * WHY: the sum of probability x sense vector gives the expected similarity to the right sense. It finds about twice as many
   * related concepts as the query (measured), because the query also carries the rest of the sentence.
   */
  meaning(prepared: Prepared, words: Map<string, Similarities>, model?: ModelScale): Map<string, WeightedRows> | null {
    if (prepared.kind !== 'word') return null;
    const rows: { dictionaryId: string; ref: string; total: number; vector: boolean; hasVector: boolean }[] = [];
    const zOf = scale(words, model?.typicalSpread);
    for (const [id, f] of prepared.found) {
      const L = this.indexOf(id, f);
      if (!L) continue;
      const simOf = wantedSimilarities(L, prepared.wanted.get(id)!, words.get(id));
      for (const { item, signals, weights, vector } of sensesOf(f, simOf, zOf, model)) {
        // WHY without the user's weights: they change the order, not what is found (decision L10-1)
        rows.push({ dictionaryId: id, ref: L.items[item].id, total: score(signals, weights).total, vector, hasVector: simOf.has(item) });
      }
    }
    const share = logShares(acrossKinds(rows, rows.map((r) => r.total)));
    const out = new Map<string, WeightedRows>();
    rows.forEach((r, k) => {
      if (!r.hasVector) return;
      let m = out.get(r.dictionaryId);
      if (!m) out.set(r.dictionaryId, (m = { refs: [], weights: [] }));
      m.refs.push(r.ref);
      m.weights.push(Math.exp(share[k]));
    });
    return out.size ? out : null;
  }

  /** words: what the selection names; similar: what is close in meaning. answers: null without a model */
  rank(prepared: Prepared, answers: Answers | null, options: RankOptions): { words: Result[]; similar: Result[] } {
    const { limit, minSimilarity = () => null, perDictionaryLimit = () => undefined, dictionaryWeight = () => 1, layerWeights = () => ({}), model } = options;
    const wordRows: Row[] = [];
    const similarRows: Row[] = [];
    const senseRows: { dictionaryId: string; vector: boolean; row: Row; lift: number }[] = [];
    const zOf = answers && scale(answers.words, model?.typicalSpread);
    const zNear = answers && scale(answers.similar, model?.typicalSpread);

    for (const [id, f] of prepared.found) {
      const L = this.indexOf(id, f);
      if (!L) continue;
      const simOf = wantedSimilarities(L, prepared.wanted.get(id)!, answers?.words.get(id));
      const factor = layerFactors(layerWeights(id));
      const lift = Math.log(dictionaryWeight(id));
      const put = (list: Row[], kind: Result['kind'], item: number, word: string, signals: Signals, weights: Signals, similarity = simOf.get(item) ?? null): void => {
        const neutral = score(signals, weights);
        const mine = score(signals, weights, factor);
        list.push({ dictionaryId: id, id: L.items[item].id, word, kind, neutral: neutral.total, mine: mine.total + lift, layers: mine.layers, similarity });
      };

      for (const s of sensesOf(f, simOf, zOf, model)) {
        put(wordRows, 'sense', s.item, s.word, s.signals, s.weights);
        senseRows.push({ dictionaryId: id, vector: s.vector, row: wordRows[wordRows.length - 1], lift });
      }
      for (const [item, s] of f.named) {
        const similarity = zOf && simOf.has(item) ? zOf(simOf.get(item)!) : 0;
        put(wordRows, 'named', item, s.word, { covered: s.covered, meaning: s.meaning, similarity }, NAMED_WEIGHTS);
      }
      // WHY -k: the words that contain the selection come already ordered
      f.partial.forEach(({ item, word }, k) => put(wordRows, 'partial', item, word, { order: -k }, { order: 1 }));

      if (!zNear) continue;
      const min = minSimilarity(id);
      const taken = new Set([...f.senses.keys(), ...f.named.keys(), ...f.partial.map((p) => p.item)]);
      const close: [number, number][] = [];
      for (const h of answers.similar.get(id)?.hits ?? []) {
        const item = L.itemOf.get(h.ref);
        if (item === undefined || taken.has(item)) continue;
        if (min === null ? zNear(h.sim) >= AUTO_MIN_Z : h.sim >= min) {
          close.push([item, h.sim]);
          taken.add(item);
        }
      }
      // WHY by concept number: equal similarities keep the order of the file, not the engine's
      for (const [item, sim] of close.sort((a, b) => a[0] - b[0])) put(similarRows, 'similar', item, L.items[item].names[0] ?? '', { similarity: zNear(sim) }, { similarity: 1 }, sim);
    }
    // WHY without the dictionary weight and added again: the weight must not be shared out inside a kind
    const neutral = acrossKinds(senseRows, senseRows.map((s) => s.row.neutral));
    const mine = acrossKinds(senseRows, senseRows.map((s) => s.row.mine - s.lift));
    senseRows.forEach(({ row, lift }, k) => {
      row.neutral = neutral[k];
      row.mine = mine[k] + lift;
    });
    return { words: order(wordRows, limit, perDictionaryLimit), similar: order(similarRows, limit, perDictionaryLimit) };
  }

  /** The word index the candidates were taken from, if it is still there */
  private indexOf(id: string, f: Candidates): Lexicon | null {
    const dictionary = this.dictionaries.get(id);
    return dictionary?.version === f.version ? dictionary.index : null;
  }
}

/** Raw similarity -> standard deviations above the mean; null for answers over no vectors, which have no scale */
function scale(answers: Map<string, Similarities>, typicalSpread?: number): ((x: number) => number) | null {
  const spread = spreadOf(answers.values(), typicalSpread);
  return spread && ((x) => (x - spread.mean) / spread.sd);
}

/** Concept -> its raw similarity, for the wanted concepts that have a vector */
function wantedSimilarities(L: Lexicon, wanted: string[], answer: Similarities | undefined): Map<number, number> {
  const simOf = new Map<number, number>();
  if (!answer) return simOf;
  wanted.forEach((ref, k) => {
    const item = L.itemOf.get(ref);
    const sim = answer.refs[k];
    if (item !== undefined && sim != null) simOf.set(item, sim);
  });
  return simOf;
}

function sensesOf(f: Candidates, simOf: Map<number, number>, zOf: ((x: number) => number) | null, model?: ModelScale): SenseSignalsOfItem[] {
  // WHY all or none: senses of one word scored with different weights cannot be compared
  const complete = zOf !== null && f.senses.size > 0 && [...f.senses.keys()].every((i) => simOf.has(i));
  const weights = complete ? { ...SENSE_WEIGHTS, similarity: model?.similarityWeight ?? SENSE_WEIGHTS.similarity } : SENSE_WEIGHTS_NO_VECTOR;
  return [...f.senses].map(([item, s]) => ({
    item,
    word: s.word,
    signals: complete ? { ...s.f, similarity: zOf(simOf.get(item)!) } : s.f,
    weights,
    vector: complete,
  }));
}

/**
 * WHY: senses with and without a vector are scored with different weights, so their totals cannot stand in one softmax.
 * When both kinds are there, each becomes log shares of its own, counted by the share of the dictionaries of that kind.
 */
function acrossKinds(rows: { dictionaryId: string; vector: boolean }[], scores: number[]): number[] {
  const kinds = [true, false].map((vector) => rows.flatMap((r, i) => (r.vector === vector ? [i] : [])));
  if (kinds.some((kind) => !kind.length)) return scores;
  const all = new Set(rows.map((r) => r.dictionaryId)).size;
  const out = [...scores];
  for (const kind of kinds) {
    const share = logShares(kind.map((i) => scores[i]));
    const part = Math.log(new Set(kind.map((i) => rows[i].dictionaryId)).size / all);
    kind.forEach((i, k) => { out[i] = share[k] + part; });
  }
  return out;
}

/** The multiplier of each layer's signals */
function layerFactors(own: Partial<Record<Layer, number>>): Partial<Record<Layer, number>> {
  const factor: Partial<Record<Layer, number>> = {};
  for (const layer of new Set(Object.values(LAYER))) factor[layer] = (own[layer] ?? NEUTRAL_LAYER) / NEUTRAL_LAYER;
  return factor;
}

/** WHY two scores: the neutral one decides which results are shown, the user's weights only reorder those (decision L10-1) */
function order(rows: Row[], limit: number, perDictionaryLimit: (dictionaryId: string) => number | undefined): Result[] {
  if (!rows.length) return [];
  // WHY over all rows: the probabilities of the candidates sum to 1, shown or not
  const share = logShares(rows.map((r) => r.mine));
  const probability = new Map(rows.map((r, i) => [r, Math.exp(share[i])]));
  const used = new Map<string, number>();
  const kept: Row[] = [];
  for (const r of [...rows].sort((a, b) => b.neutral - a.neutral)) {
    if (kept.length >= limit) break;
    const n = used.get(r.dictionaryId) ?? 0;
    if (n >= (perDictionaryLimit(r.dictionaryId) ?? Infinity)) continue;
    used.set(r.dictionaryId, n + 1);
    kept.push(r);
  }
  const before = new Map(kept.map((r, i) => [r, i + 1]));
  kept.sort((a, b) => b.mine - a.mine);
  return kept.map((r, i) => ({
    dictionaryId: r.dictionaryId,
    id: r.id,
    word: r.word,
    kind: r.kind,
    probability: r.kind === 'sense' ? probability.get(r)! : null,
    similarity: r.similarity,
    layers: r.layers,
    rankBefore: before.get(r)!,
    rank: i + 1,
    margin: i === 0 && kept.length > 1 ? r.mine - kept[1].mine : null,
  }));
}

/** Concepts of words that contain the selection ("diabet" -> "diabetes"): those that start with it first, then the shortest */
function containing(L: Lexicon, selected: string): { item: number; word: string }[] {
  const key = keyOf(selected);
  if (key.length < MIN_PARTIAL_LENGTH) return [];
  const hits: { inside: number; length: number; senses: number[] }[] = [];
  for (const [k, senses] of L.byKey) {
    const at = k.indexOf(key);
    if (at >= 0) hits.push({ inside: at > 0 ? 1 : 0, length: k.length, senses });
  }
  hits.sort((a, b) => a.inside - b.inside || a.length - b.length);
  const byItem = new Map<number, string>();
  for (const s of hits.slice(0, MAX_PARTIAL).flatMap((h) => h.senses)) {
    const { item, word } = L.senses[s];
    if (!byItem.has(item)) byItem.set(item, word);
  }
  return [...byItem].slice(0, MAX_PARTIAL).map(([item, word]) => ({ item, word }));
}
