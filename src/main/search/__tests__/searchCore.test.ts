import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SearchCore, type Answers, type DictionarySource, type Prepared, type RankOptions, type Result, type Selection, type Similarities } from '../searchCore';
import fixture from './fixtures/searchFixture.json';
import golden from './fixtures/searchGolden.json';

const MODEL = new Uint8Array(readFileSync(join(__dirname, '../../../../resources/search/pos-en.bin')));
const ENGLISH: DictionarySource = { lexicons: [fixture.english], edges: fixture.edges };
const BOTH: DictionarySource = { lexicons: [fixture.english, fixture.japanese], edges: fixture.edges };
const NOTES: DictionarySource = {
  items: [{ id: 'note-bank', name: 'bank', synonyms: ['piggy bank'], reading: 'ばんく', definition: 'a box for coins at home' }],
};

function coreOf(dictionaries: Record<string, DictionarySource> = { d: BOTH }, trained = true): SearchCore {
  const core = new SearchCore(trained ? { partOfSpeechModel: MODEL } : {});
  for (const [id, dictionary] of Object.entries(dictionaries)) core.add(id, dictionary);
  return core;
}

/** "a [word] b" -> a selection */
function at(marked: string): Selection {
  const [before, text, after] = marked.split(/[[\]]/);
  return { before, text, after };
}

function search(core: SearchCore, selection: Selection, options: Partial<RankOptions> = {}) {
  const prepared = core.prepare(selection);
  return { prepared, ...core.rank(prepared, null, { limit: 10, ...options }) };
}

const ids = (results: Result[]): string[] => results.map((r) => r.id);
const word = (text: string): Selection => ({ before: '', text, after: '' });

/** Made-up similarities of every concept a selection needs, plus the given hits */
function sims(prepared: Prepared, id: string, hits: [string, number][] = []): Similarities {
  const wanted = prepared.wanted.get(id) ?? [];
  return { hits: hits.map(([ref, sim]) => ({ ref, sim })), refs: wanted.map((_, k) => 0.3 + (k % 5) / 20), mean: 0.4, sd: 0.08, count: 1000 };
}

/** The same made-up numbers for both questions, for one dictionary */
function answers(prepared: Prepared, id: string, hits: [string, number][] = []): Answers {
  const one = new Map([[id, sims(prepared, id, hits)]]);
  return { words: one, similar: one };
}

/** Numbers equal within 1e-9, everything else equal */
function expectClose(actual: unknown, expected: unknown, path = 'result'): void {
  if (typeof expected === 'number') {
    expect(typeof actual, path).toBe('number');
    expect(Math.abs((actual as number) - expected), path).toBeLessThan(1e-9);
    return;
  }
  if (expected === null || typeof expected !== 'object') {
    expect(actual, path).toEqual(expected);
    return;
  }
  expect(Object.keys(actual as object).sort(), path).toEqual(Object.keys(expected).sort());
  for (const [key, value] of Object.entries(expected)) expectClose((actual as Record<string, unknown>)[key], value, `${path}.${key}`);
}

describe('golden results of the prototype', () => {
  const cores = { true: coreOf({ d: ENGLISH }), false: coreOf({ d: ENGLISH }, false) };

  it('the mix of rows', () => {
    const { refs, start, to, weight } = cores.true.mixOf('d')!;
    expectClose({ refs, start: [...start], to: [...to], weight: [...weight] }, golden.mix);
  });

  it.each(golden.cases.map((c, i) => [i, c.selection.text, c] as const))('case %i: %s', (_i, _text, c) => {
    const core = cores[`${c.trained}`];
    const { dictionaryWeight, layerWeights, perDictionaryLimit, limit, model } = c.options as Record<string, any>;
    const prepared = core.prepare(c.selection);
    const given: Answers | null = c.answers && { words: new Map([['d', c.answers.words]]), similar: new Map([['d', c.answers.similar]]) };
    const answer = core.rank(prepared, given, {
      limit,
      model,
      ...(dictionaryWeight && { dictionaryWeight: () => dictionaryWeight }),
      ...(layerWeights && { layerWeights: () => layerWeights }),
      ...(perDictionaryLimit && { perDictionaryLimit: () => perDictionaryLimit }),
    });
    expect(prepared.kind).toBe(c.kind);
    expect(prepared.embed).toEqual(c.embed);
    expect(prepared.wanted.get('d') ?? []).toEqual(c.wanted);
    expectClose((given && core.meaning(prepared, given.words, model))?.get('d') ?? null, c.meaning);
    // the prototype has no `word`
    const bare = (list: Result[]) => list.map(({ word: _word, ...rest }) => rest);
    expectClose(bare(answer.words), c.words);
    expectClose(bare(answer.similar), c.similar);
  });
});

describe('rules', () => {
  const selection = at('He put his money in the [bank] to earn interest on the deposit.');

  it('1: a weight changes the order only', () => {
    const core = coreOf({ d: ENGLISH, n: NOTES });
    const plain = search(core, selection, { limit: 3 }).words;
    const weighted = search(core, selection, {
      limit: 3,
      dictionaryWeight: (id) => (id === 'n' ? 10 : 0.1),
      layerWeights: () => ({ L4: 0, L8: 1 }),
    }).words;
    expect(ids(weighted).sort()).toEqual(ids(plain).sort());
    for (const r of weighted) expect(plain[r.rankBefore - 1].id).toBe(r.id);
  });

  it('2: a layer weight multiplies its signals by twice its value, a dictionary weight adds its logarithm', () => {
    const core = coreOf({ d: ENGLISH });
    const plain = search(core, selection).words;
    for (const r of search(core, selection, { layerWeights: () => ({ L4: 1 }) }).words) {
      expect(r.layers.L4 ?? 0).toBeCloseTo(2 * (plain.find((p) => p.id === r.id)!.layers.L4 ?? 0), 9);
    }
    const heavy = search(core, selection, { dictionaryWeight: () => 5 }).words;
    expect(ids(heavy)).toEqual(ids(plain));
    expect(heavy[0].margin).toBeCloseTo(plain[0].margin!, 9);
  });

  it('3: ties keep the order of the dictionaries, then of the file', () => {
    const items = [{ id: 'one', name: 'pump' }, { id: 'two', name: 'pump' }];
    const core = coreOf({ b: { items }, a: { items } });
    expect(search(core, word('pump')).words.map((r) => `${r.dictionaryId}:${r.id}`)).toEqual(['b:one', 'b:two', 'a:one', 'a:two']);
    // a replaced dictionary keeps its place
    core.add('b', { items });
    expect(search(core, word('pump')).words[0].dictionaryId).toBe('b');
    const hits: [string, number][] = [['two', 0.9], ['one', 0.9]];
    const notFound = core.prepare(word('qqqq'));
    expect(ids(core.rank(notFound, answers(notFound, 'b', hits), { limit: 5 }).similar)).toEqual(['one', 'two']);
  });

  it('4: the probabilities sum to 1 over all candidates, not over the shown ones', () => {
    const core = coreOf({ d: ENGLISH, n: NOTES });
    const all = search(core, selection).words;
    expect(all.reduce((a, r) => a + r.probability!, 0)).toBeCloseTo(1, 9);
    const two = search(core, selection, { limit: 2 }).words;
    expect(two.reduce((a, r) => a + r.probability!, 0)).toBeLessThan(1);
    expect(two[0].probability).toBeCloseTo(all.find((r) => r.id === two[0].id)!.probability!, 9);
  });

  it.each([['empty', ''], ['spaces', ' '.repeat(10000)], ['no word', '()-- ...'], ['too long', 'bank '.repeat(2001)]])(
    '5: a selection that is %s gives nothing',
    (_name, text) => {
      const { prepared, words, similar } = search(coreOf(), word(text));
      expect(prepared).toMatchObject({ kind: 'none', embed: null });
      expect([words, similar]).toEqual([[], []]);
    },
  );

  it.each([
    ['spaces', `a${' '.repeat(9990)}b`],
    ['brackets', `a.${')'.repeat(9990)}b`],
    ['full stops', `a${'.'.repeat(9990)}b`],
    ['hyphens', `a${'-'.repeat(9990)}b`],
    ['one long word', 'a'.repeat(10000)],
  ])('6: %s take no quadratic time', (_name, text) => {
    const core = coreOf();
    const started = performance.now();
    search(core, { before: text, text: 'bank', after: text });
    search(core, word(text));
    // WHY so wide: it must only tell linear from quadratic on a busy machine
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('7: a reference to an unknown id is passed over', () => {
    const core = coreOf({
      d: {
        lexicons: [{
          language: 'en',
          synset: [{ '@id': 'a', partOfSpeech: 'n', members: ['gone', 's1'], relations: [{ relType: 'also', target: 'gone' }] }],
          entry: [{ lemma: { writtenForm: 'pump' }, partOfSpeech: 'n', sense: [{ '@id': 's1', synsetRef: 'a' }, { '@id': 's2', synsetRef: 'gone' }] }],
        }],
        edges: [{ from: 'gone', to: 'a', relType: 'also' }, { from: 'a', to: 'gone', relType: 'also' }, { from: 'a', relType: 'also' }],
      },
    });
    const prepared = core.prepare(word('pump'));
    const found = core.rank(prepared, answers(prepared, 'd', [['gone', 0.99]]), { limit: 5 });
    expect(ids(found.words)).toEqual(['a']);
    expect(found.similar).toEqual([]);
  });
});

describe('lookup', () => {
  const core = coreOf();

  it.each([
    ['banks', ['bank-river', 'bank-money', 'bank-verb']],
    ['saw', ['saw-tool', 'see-look', 'see-grasp']],
    ['left', ['left-side', 'leave-go']],
    ['ran out', ['run-out']],
    ['ice creams', ['ice-cream']],
    ['ice-cream', ['ice-cream']],
    ['ice  \n cream', ['ice-cream']],
    ['better', ['good-quality']],
    ['Polish', ['polish-language', 'polish-shine']],
    ['polish', ['polish-language', 'polish-shine']],
    ['children', ['child-young']],
    ['running', ['run-move']],
    ['BANK', ['bank-river', 'bank-money', 'bank-verb']],
    ['糖尿病', ['diabetes']],
    ['とうにょうびょう', ['diabetes']],
  ])('%s', (text, expected) => {
    const found = search(core, word(text));
    expect(found.prepared.kind).toBe('word');
    expect(ids(found.words).sort()).toEqual([...expected].sort());
  });

  it('a curly apostrophe is a straight one', () => {
    const notes = coreOf({ n: { items: [{ id: 'x', name: "Ménière's disease" }] } });
    expect(ids(search(notes, word('ménière’s disease')).words)).toEqual(['x']);
  });

  it('the capital inside a sentence picks the word written that way', () => {
    expect(search(core, at('She can read [Polish] very well.')).words[0].id).toBe('polish-language');
  });

  it('words that only contain the selection are not listed again as similar', () => {
    const prepared = core.prepare(word('diabet'));
    const found = core.rank(prepared, answers(prepared, 'd', [['diabetes', 0.95], ['food', 0.9]]), { limit: 5 });
    expect(found.words.map((r) => [r.id, r.kind])).toEqual([['diabetes', 'partial'], ['diabetic', 'partial']]);
    expect(ids(found.similar)).toEqual(['food']);
  });
});

describe('the word of a result', () => {
  it('is the word of the matched sense, not the first name of the concept', () => {
    const found = search(coreOf(), word('banks')).words;
    expect(found.find((r) => r.id === 'bank-money')!.word).toBe('bank');
    expect(search(coreOf(), word('understood')).words[0].word).toBe('understand');
  });

  it('is kept for words found inside a longer selection and for partial words', () => {
    const inside = search(coreOf(), word('they keep it in a bank')).words;
    expect(inside.find((r) => r.id === 'bank-money')).toMatchObject({ kind: 'named', word: 'bank' });
    expect(search(coreOf(), word('epositor')).words[0]).toMatchObject({ kind: 'partial', word: 'depository institution' });
  });

  it('is the first name of a similar concept', () => {
    const core = coreOf();
    const prepared = core.prepare(word('qqqq'));
    const found = core.rank(prepared, answers(prepared, 'd', [['bank-money', 0.9]]), { limit: 5 });
    expect(found.similar[0].word).toBe('depository institution');
  });
});

describe('the likely meaning and the mix of rows', () => {
  const selection = at('She sat on the [bank] of the river.');

  it('the senses weigh as much as their probability without the weights of the user', () => {
    const core = coreOf({ d: ENGLISH, n: NOTES });
    const prepared = core.prepare(selection);
    const both = new Map([['d', sims(prepared, 'd')], ['n', sims(prepared, 'n')]]);
    const meaning = core.meaning(prepared, both)!;
    const found = core.rank(prepared, { words: both, similar: new Map() }, { limit: 10 }).words;
    expect(found.length).toBeGreaterThan(2);
    for (const r of found) {
      const m = meaning.get(r.dictionaryId)!;
      expect(m.weights[m.refs.indexOf(r.id)]).toBeCloseTo(r.probability!, 9);
    }
  });

  it('a sense without a vector has no part in it', () => {
    const core = coreOf({ d: ENGLISH, n: NOTES });
    const prepared = core.prepare(selection);
    const some = sims(prepared, 'd');
    some.refs[0] = null;
    const meaning = core.meaning(prepared, new Map([['d', some]]))!;
    expect([...meaning.keys()]).toEqual(['d']);
    expect(meaning.get('d')!.refs).toEqual(prepared.wanted.get('d')!.slice(1));
  });

  it.each([['a longer selection', word('they keep it in a bank')], ['nothing', word('qqqq')]])('%s has none', (_name, text) => {
    const core = coreOf();
    const prepared = core.prepare(text);
    expect(core.meaning(prepared, new Map([['d', sims(prepared, 'd')]]))).toBeNull();
  });

  it('a word without any vector has none', () => {
    const core = coreOf();
    expect(core.meaning(core.prepare(selection), new Map())).toBeNull();
  });

  it('every mixed row sums to 1, and flat items have no mix', () => {
    const core = coreOf({ d: BOTH, n: NOTES });
    const { start, weight, refs, to } = core.mixOf('d')!;
    expect(start.length).toBe(refs.length + 1);
    expect(start.at(-1)).toBe(to.length);
    for (let i = 0; i < refs.length; i++) {
      const row = weight.subarray(start[i], start[i + 1]);
      if (row.length) expect(row.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    }
    expect(core.mixOf('n')).toBeNull();
    expect(core.mixOf('unknown')).toBeNull();
  });
});

describe('part of speech, vectors and kinds of dictionaries', () => {
  it('finds short words of a script without spaces inside a longer selection', () => {
    const core = coreOf({ j: { items: [{ id: 'heart', name: '心臓' }, { id: 'lung', name: '肺炎' }, { id: 'particle', name: 'の' }] } });
    expect(ids(search(core, word('心臓の病気と肺炎')).words).sort()).toEqual(['heart', 'lung']);
  });

  it('finds a flat item by its code, with and without the scheme, and by its id, once per word', () => {
    const items = [
      { id: 'dm-2', name: 'type 2 diabetes', code: 'ICD10: E11' },
      { id: '#1', name: 'cold', code: 'cold' },
      { id: 'same', name: 'same', code: 'same', synonyms: ['Same'] },
    ];
    const core = coreOf({ c: { items } });
    for (const text of ['ICD10: E11', 'E11', 'dm-2']) {
      expect(search(core, word(text)).words).toMatchObject([{ id: 'dm-2', kind: 'sense', word: 'type 2 diabetes' }]);
    }
    expect(search(core, word('#1')).words).toEqual([]);
    const lexicon = core.add('c', { items });
    for (const text of ['cold', 'same']) expect(lexicon.lookup(text)).toHaveLength(1);
  });

  it('shares the probability between dictionaries with and without vectors by their number', () => {
    const core = coreOf({ d: ENGLISH, n: NOTES });
    const prepared = core.prepare(at('She sat on the [bank] of the river.'));
    const one = answers(prepared, 'd');
    for (const options of [{}, { layerWeights: () => ({ L3: 1 }) }]) {
      const found = core.rank(prepared, one, { limit: 10, ...options }).words;
      expect(found.find((r) => r.dictionaryId === 'n')!.probability).toBeCloseTo(0.5, 9);
    }
    const heavy = core.rank(prepared, one, { limit: 10, dictionaryWeight: (id) => (id === 'n' ? 3 : 1) }).words;
    expect(heavy.find((r) => r.dictionaryId === 'n')!.probability).toBeCloseTo(0.75, 9);
    const meaning = core.meaning(prepared, one.words)!;
    expect(meaning.get('d')!.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(0.5, 9);
  });

  it('a noun place and a verb place give different first senses', () => {
    const core = coreOf();
    expect(search(core, at('I want a [saw] for the wood.')).words[0].id).toBe('saw-tool');
    expect(search(core, at('I [saw] the man yesterday.')).words[0].id.startsWith('see-')).toBe(true);
  });

  it('works without similarities and with them for one of two dictionaries', () => {
    const core = coreOf({ d: ENGLISH, n: NOTES });
    const prepared = core.prepare(at('She sat on the [bank] of the river.'));
    const none = core.rank(prepared, null, { limit: 10 }).words;
    const one = core.rank(prepared, answers(prepared, 'd'), { limit: 10 }).words;
    expect(ids(one).sort()).toEqual(ids(none).sort());
    expect(one.find((r) => r.dictionaryId === 'd')!.similarity).not.toBeNull();
    expect(one.find((r) => r.dictionaryId === 'n')!.similarity).toBeNull();
  });

  it('a flat item is not pushed down for having no part of speech', () => {
    const core = coreOf({ d: ENGLISH, n: NOTES });
    const found = search(core, at('She sat on the [bank] of the river.')).words;
    const best = Math.max(...found.filter((r) => r.dictionaryId === 'd').map((r) => r.layers.L3!));
    expect(found.find((r) => r.dictionaryId === 'n')!.layers.L3).toBeGreaterThanOrEqual(best);
    expect(ids(search(core, word('piggy banks')).words)).toContain('note-bank');
    expect(ids(search(core, word('ばんく')).words)).toEqual(['note-bank']);
  });

  it('joins the concepts of two lexicon files by their id and follows proposed edges only', () => {
    const core = coreOf();
    expect(ids(search(core, word('川')).words)).toEqual(['river']);
    const mix = core.mixOf('d')!;
    const i = mix.refs.indexOf('diabetes');
    const linked = [...mix.to.subarray(mix.start[i], mix.start[i + 1])].map((k) => mix.refs[k]);
    expect(linked).toContain('food');
    expect(linked).not.toContain('river');
  });

  it('forgets a removed dictionary, also for an earlier prepare', () => {
    const core = coreOf({ d: ENGLISH });
    const prepared = core.prepare(word('bank'));
    core.remove('d');
    expect(core.rank(prepared, null, { limit: 5 })).toEqual({ words: [], similar: [] });
  });
});
