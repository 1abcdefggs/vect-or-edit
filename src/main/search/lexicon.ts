// The word index of one dictionary: written word -> senses, with what the ranking needs of every sense.
import { CountedPartOfSpeech, TAGS, tokens, type PartOfSpeechTagger } from './partOfSpeech';
import { bag, baseForms, keyOf, stemCounts } from './text';

/** A text of WN-LMF: plain or { value } */
type WnText = string | { value?: string };
export interface WnRelation {
  relType: string;
  target: string;
}
/** One element of @graph of a lexicon file (WN-LMF 1.5 as JSON); only what the search reads */
export interface WnLexicon {
  language?: string;
  synset?: {
    '@id': string;
    partOfSpeech?: string;
    definition?: { gloss?: WnText }[];
    example?: WnText[];
    members?: string[];
    relations?: WnRelation[];
  }[];
  entry?: {
    lemma?: { writtenForm?: string; pronunciation?: { notation?: string; value?: string }[] };
    partOfSpeech?: string;
    form?: { writtenForm?: string }[];
    sense?: { '@id': string; synsetRef: string; relations?: WnRelation[] }[];
  }[];
}
/** A row of graph.json */
export interface GraphEdge {
  from: string;
  to?: unknown;
  relType: string;
  status?: string;
}
/** An item of a v2 (or older) dictionary and of the user notes */
export interface FlatItem {
  id: string;
  name: string;
  reading?: string;
  synonyms?: string[];
  definition?: string;
  code?: string;
}
export type DictionarySource = { lexicons: WnLexicon[]; edges: GraphEdge[] } | { items: FlatItem[] };

export interface Concept {
  id: string;
  names: string[];
  definition: string;
  examples: string[];
  tag: string;
}
export interface Sense {
  item: number;
  /** Place among the senses of its word, the first is 0 */
  order: number;
  tag: string;
  word: string;
  /** English endings can lead to this sense */
  english: boolean;
  /** WHY: a flat item has no part of speech, so an English ending of any part of speech can lead to it */
  anyTag: boolean;
  tagger: PartOfSpeechTagger;
}
export interface Found {
  sense: number;
  inflected: number;
}
/** A sparse matrix over the concepts: row i has the entries start[i] to start[i + 1] - 1 of `to` and `weight` */
export interface RowMix {
  refs: string[];
  start: Uint32Array;
  to: Uint32Array;
  weight: Float32Array;
}
interface Linked {
  taxonomy: number[];
  relations: number[];
  count: number;
}

// WHY apart: these relations are layer L5, every other relation is L8
const TAXONOMY = new Set(['hypernym', 'hyponym', 'instance_hypernym', 'instance_hyponym']);
// Linked concepts of each kind that are looked at. WHY: a few concepts have hundreds of links
const MAX_LINKED = 40;
// Shares of a concept's own vector and of the means of its linked concepts. WHY these: measured; every mix near one third each does as well
const MIX = { own: 0.4, taxonomy: 0.3, relations: 0.3 };
// WHY: WN-LMF writes a part of speech as a word or as its letter
const TAG: Record<string, string> = { noun: 'n', verb: 'v', adjective: 'a', adjective_satellite: 'a', adverb: 'r' };
// WHY four: longer names are rare in example sentences
const MAX_EXAMPLE_WORDS = 4;

const textOf = (x: WnText | undefined): string => (typeof x === 'string' ? x : (x?.value ?? ''));
const tagOf = (partOfSpeech: string | undefined): string => TAG[partOfSpeech ?? ''] ?? partOfSpeech ?? '';
const isEnglish = (language: string | undefined): boolean => /^en\b/i.test(language ?? '');

function listOf<K, V>(map: Map<K, V[]>, key: K): V[] {
  let list = map.get(key);
  if (!list) map.set(key, (list = []));
  return list;
}

export class Lexicon {
  readonly items: Concept[] = [];
  readonly itemOf = new Map<string, number>();
  readonly senses: Sense[] = [];
  readonly byKey = new Map<string, number[]>();
  private readonly forms = new Map<string, [string, string][]>();
  /** 2 x concept + (1: above or below); start[i] is where the links of concept i begin */
  private start = new Int32Array(1);
  private link = new Int32Array(0);
  private readonly bags = new Map<number, { own: Set<string>; taxonomy: Set<string>; relations: Set<string> }>();
  private readonly linked = new Map<number, Linked>();
  private df = new Map<string, number>();

  constructor(source: DictionarySource, trained: PartOfSpeechTagger | null = null) {
    if ('items' in source) this.addFlatItems(source.items, trained);
    else this.addLexicons(source.lexicons, source.edges, trained);
    this.df = stemCounts(this.ownTexts());
  }

  private conceptOf(id: string, tag: string): number {
    let i = this.itemOf.get(id);
    if (i === undefined) {
      i = this.items.length;
      this.itemOf.set(id, i);
      this.items.push({ id, names: [], definition: '', examples: [], tag });
    }
    this.items[i].tag ||= tag;
    return i;
  }

  private addSense(keys: string[], sense: Sense): void {
    for (const key of keys) listOf(this.byKey, key).push(this.senses.length);
    this.senses.push(sense);
  }

  private addDefinition(i: number, definition: string): void {
    const item = this.items[i];
    item.definition = [item.definition, definition].filter(Boolean).join(' ');
  }

  private addFlatItems(items: FlatItem[], trained: PartOfSpeechTagger | null): void {
    // WHY the English model: the items say no language, and a concept without a part of speech takes the model's best value
    const tagger = trained ?? new CountedPartOfSpeech();
    // WHY by concept: two entries with one id are one concept, and it gives one sense per word
    const taken = new Map<number, Set<string>>();
    for (const flat of items) {
      const i = this.conceptOf(flat.id, '');
      const names = [...new Set([flat.name, ...(flat.synonyms ?? []), flat.reading])].filter((n): n is string => !!n);
      this.items[i].names.push(...names);
      this.addDefinition(i, flat.definition ?? '');
      let seen = taken.get(i);
      if (!seen) taken.set(i, (seen = new Set()));
      const add = (keys: string[], word: string, english: boolean): void => {
        // WHY hyphens as spaces: lookup() tries both spellings, so they are one word
        const fresh = [...new Set(keys)].filter((k) => k && !seen.has(k.replaceAll('-', ' ')));
        for (const k of fresh) seen.add(k.replaceAll('-', ' '));
        if (fresh.length) this.addSense(fresh, { item: i, order: 0, tag: '', word, english, anyTag: true, tagger });
      };
      for (const word of names) add([keyOf(word)], word, true);
      // WHY: an item is also looked for by its code, with or without the scheme, and by its id, unless that was made up (#3)
      const code = flat.code ?? '';
      const codes = [code, code.slice(code.indexOf(':') + 1), /^#\d+$/.test(flat.id) ? '' : flat.id];
      // WHY not English: an ending must not lead to a code
      if (names.length) add(codes.map(keyOf), names[0], false);
    }
  }

  private addLexicons(lexicons: WnLexicon[], edges: GraphEdge[], trained: PartOfSpeechTagger | null): void {
    // WHY a synset id met again is the same concept: a second language file adds its words to it
    const members = new Map<number, string[]>();
    for (const lexicon of lexicons) {
      for (const s of lexicon.synset ?? []) {
        const i = this.conceptOf(s['@id'], tagOf(s.partOfSpeech));
        this.addDefinition(i, textOf(s.definition?.[0]?.gloss));
        this.items[i].examples.push(...(s.example ?? []).map(textOf));
        listOf(members, i).push(...(s.members ?? []));
      }
    }

    // WHY one map to the sense, not one for each thing read from it: this loop is the slowest part of indexing
    const senseOfId = new Map<string, number>();
    // WHY one counted model for each language: the word order of one says nothing about another
    const counted = new Map<string, CountedPartOfSpeech>();
    const taggers = lexicons.map((lexicon) => {
      const english = isEnglish(lexicon.language);
      // WHY two ways: the trained model is right more often, but there is one for English only; any other lexicon teaches a simple one with its own examples
      if (english && trained) return trained;
      const language = english ? 'en' : (lexicon.language ?? '').toLowerCase();
      let model = counted.get(language);
      if (!model) counted.set(language, (model = new CountedPartOfSpeech()));
      return model;
    });

    lexicons.forEach((lexicon, l) => {
      const english = isEnglish(lexicon.language);
      for (const e of lexicon.entry ?? []) {
        const word = e.lemma?.writtenForm;
        if (!word) continue;
        const key = keyOf(word);
        const tag = tagOf(e.partOfSpeech);
        // WHY readings as keys of the same senses: a Japanese word is also selected as it is read, and the reading is no inflected form
        const readings = (e.lemma?.pronunciation ?? []).filter((p) => p.notation === 'kana' && p.value).map((p) => keyOf(p.value!));
        const keys = [...new Set([key, ...readings])];
        (e.sense ?? []).forEach((s, order) => {
          const item = this.itemOf.get(s.synsetRef);
          if (item === undefined) return;
          senseOfId.set(s['@id'], this.senses.length);
          this.addSense(keys, { item, order, tag, word, english, anyTag: false, tagger: taggers[l] });
        });
        for (const f of e.form ?? []) {
          if (!f.writtenForm) continue;
          const k = keyOf(f.writtenForm);
          if (k !== key) listOf(this.forms, k).push([key, tag]);
        }
      }
    });

    // WHY members first, then the other senses: members give the synset's own order, but a file may leave them out
    this.nameConcepts(members, senseOfId);
    this.addLinks(lexicons, edges, senseOfId);
    lexicons.forEach((lexicon, l) => {
      const model = taggers[l];
      if (model instanceof CountedPartOfSpeech) this.learnExamples(model, lexicon);
    });
  }

  /** WHY members first, then the other senses: members give the synset's own order, but a file may leave them out */
  private nameConcepts(members: Map<number, string[]>, senseOfId: Map<string, number>): void {
    const named = new Uint8Array(this.senses.length);
    const name = (s: number): void => {
      if (named[s]) return;
      named[s] = 1;
      this.items[this.senses[s].item].names.push(this.senses[s].word);
    };
    for (const ids of members.values()) {
      for (const id of ids) {
        const s = senseOfId.get(id);
        if (s !== undefined) name(s);
      }
    }
    for (let s = 0; s < this.senses.length; s++) name(s);
  }

  private addLinks(lexicons: WnLexicon[], edges: GraphEdge[], senseOfId: Map<string, number>): void {
    // WHY both directions: a package stores one direction only (04-04 L5-1), and the count of relations is a signal
    const from: number[] = [];
    const to: number[] = [];
    const above: number[] = [];
    const at = (id: string): number | undefined => this.itemOf.get(id) ?? this.senses[senseOfId.get(id) ?? -1]?.item;
    const add = (a: number | undefined, b: number | undefined, type: string): void => {
      if (a === undefined || b === undefined || a === b) return;
      from.push(a);
      to.push(b);
      above.push(TAXONOMY.has(type) ? 1 : 0);
    };
    for (const lexicon of lexicons) {
      for (const s of lexicon.synset ?? []) {
        for (const r of s.relations ?? []) add(this.itemOf.get(s['@id']), at(r.target), r.relType);
      }
    }
    for (const lexicon of lexicons) {
      for (const e of lexicon.entry ?? []) {
        for (const s of e.sense ?? []) {
          for (const r of s.relations ?? []) add(this.itemOf.get(s.synsetRef), at(r.target), r.relType);
        }
      }
    }
    for (const r of edges) {
      if (r.status !== 'rejected' && typeof r.to === 'string') add(at(r.from), at(r.to), r.relType);
    }

    // WHY flat arrays: two sets per concept took a third of the loading time
    const start = new Int32Array(this.items.length + 1);
    for (let k = 0; k < from.length; k++) {
      start[from[k] + 1]++;
      start[to[k] + 1]++;
    }
    for (let i = 0; i < this.items.length; i++) start[i + 1] += start[i];
    const next = start.slice();
    this.start = start;
    this.link = new Int32Array(2 * from.length);
    for (let k = 0; k < from.length; k++) {
      this.link[next[from[k]]++] = 2 * to[k] + above[k];
      this.link[next[to[k]]++] = 2 * from[k] + above[k];
    }
  }

  private learnExamples(model: CountedPartOfSpeech, lexicon: WnLexicon): void {
    const english = isEnglish(lexicon.language);
    for (const s of lexicon.synset ?? []) {
      const item = this.items[this.itemOf.get(s['@id'])!];
      if (!TAGS.includes(item.tag)) continue;
      const keys = new Set(item.names.map(keyOf));
      for (const example of s.example ?? []) this.learn(model, keys, item.tag, textOf(example), english);
    }
  }

  /** The first place in the example where one of the concept's words stands, the longest there first */
  private learn(model: CountedPartOfSpeech, keys: Set<string>, tag: string, example: string, english: boolean): void {
    const T = tokens(example);
    for (let i = 0; i < T.length; i++) {
      for (let l = MAX_EXAMPLE_WORDS - 1; l >= 0; l--) {
        if (!T[i + l]) continue;
        const k = T.slice(i, i + l + 1).map((x) => x.w).join(' ');
        const isName = keys.has(k) || (l === 0 && (this.forms.get(k)?.some(([b]) => keys.has(b)) || (english && baseForms(k).some(([b]) => keys.has(b)))));
        if (isName) {
          model.add(T, i, i + l, tag);
          return;
        }
      }
    }
  }

  private *ownTexts(): Iterable<string> {
    for (const item of this.items) yield this.ownText(item);
  }

  private ownText(item: Concept): string {
    return `${item.names.join(' ')} ${item.definition} ${item.examples.join(' ')}`;
  }

  /** The stems of a concept's own text, of the names above and below it, and of the names it is linked to otherwise */
  bagsOf(i: number): { own: Set<string>; taxonomy: Set<string>; relations: Set<string> } {
    let b = this.bags.get(i);
    if (!b) {
      const { taxonomy, relations } = this.linkedOf(i);
      const names = (list: number[]): Set<string> => bag(list.map((r) => this.items[r].names.join(' ')).join(' '));
      this.bags.set(i, (b = { own: bag(this.ownText(this.items[i])), taxonomy: names(taxonomy), relations: names(relations) }));
    }
    return b;
  }

  linkedOf(i: number): Linked {
    let found = this.linked.get(i);
    if (!found) this.linked.set(i, (found = this.linksOf(i)));
    return found;
  }

  /** The concepts above and below it, those linked in another way (at most MAX_LINKED each), and the number of all */
  private linksOf(i: number): Linked {
    const taxonomy = new Set<number>();
    const every = new Set<number>();
    for (const x of this.link.subarray(this.start[i], this.start[i + 1])) {
      every.add(x >> 1);
      if (x & 1) taxonomy.add(x >> 1);
    }
    const relations: number[] = [];
    for (const r of every) {
      if (relations.length < MAX_LINKED && !taxonomy.has(r)) relations.push(r);
    }
    return { taxonomy: [...taxonomy].slice(0, MAX_LINKED), relations, count: every.size };
  }

  /**
   * How the vector of each concept is mixed with those of its linked concepts; null without links.
   * WHY: a definition is short; with its neighbours the vector finds the right sense more often (measured: +2 points)
   */
  mix(): RowMix | null {
    if (!this.link.length) return null;
    const start = new Uint32Array(this.items.length + 1);
    const to: number[] = [];
    const weight: number[] = [];
    const put = (i: number, w: number): void => {
      to.push(i);
      weight.push(w);
    };
    for (let i = 0; i < this.items.length; i++) {
      if (this.start[i] < this.start[i + 1]) {
        // WHY linksOf, not linkedOf: the lists of all concepts must not stay in the cache
        const { taxonomy, relations } = this.linksOf(i);
        put(i, MIX.own + (taxonomy.length ? 0 : MIX.taxonomy) + (relations.length ? 0 : MIX.relations));
        for (const r of taxonomy) put(r, MIX.taxonomy / taxonomy.length);
        for (const r of relations) put(r, MIX.relations / relations.length);
      }
      start[i + 1] = to.length;
    }
    return { refs: this.items.map((item) => item.id), start, to: Uint32Array.from(to), weight: Float32Array.from(weight) };
  }

  idf(t: string): number {
    return Math.log(this.items.length / (this.df.get(t) ?? 1));
  }

  has(word: string): boolean {
    return this.lookup(word).length > 0;
  }

  /** Every sense the written word can have. Spelling first, then the forms of the dictionary, then the English endings */
  lookup(word: string): Found[] {
    const key = keyOf(word);
    const out = new Map<number, number>();
    const add = (k: string, tag: string, inflected: number, byEnding: boolean): void => {
      for (const s of this.byKey.get(k) ?? []) {
        if (out.has(s)) continue;
        const sense = this.senses[s];
        if (byEnding && !sense.english) continue;
        if (!tag || sense.anyTag || sense.tag === tag || (tag === 'a' && sense.tag === 'r')) out.set(s, inflected);
      }
    };
    const addBases = (written: string, rebuild: (base: string) => string): void => {
      for (const [k, tag] of this.forms.get(written) ?? []) add(rebuild(k), tag, 1, false);
      for (const [k, tag] of baseForms(written)) add(rebuild(k), tag, 1, true);
    };
    for (const k of new Set([key, key.replaceAll('-', ' '), key.replaceAll(' ', '-')])) add(k, '', 0, false);
    addBases(key, (base) => base);
    // "ran out" -> "run out", "ice creams" -> "ice cream": the first or the last word may be inflected
    const first = key.indexOf(' ');
    const last = key.lastIndexOf(' ');
    if (first > 0) {
      addBases(key.slice(0, first), (base) => base + key.slice(first));
      addBases(key.slice(last + 1), (base) => key.slice(0, last + 1) + base);
    }
    return [...out].map(([sense, inflected]) => ({ sense, inflected }));
  }
}
