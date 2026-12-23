import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('../../editor/editorManager.js', () => ({ insertTextIntoEditor: () => {} }));
vi.mock('../../core/icons.js', () => ({ icons: {} }));
// The dictionary names the cards asked to show
const named = vi.hoisted(() => [] as string[]);
vi.mock('../../core/i18n.js', () => ({
  i18n: {},
  t: (key: string, params?: { name?: string }) => {
    if (key === 'breakdown_dictionary') named.push(params?.name ?? '');
    return key;
  },
}));
vi.mock('../../core/aiStateManager.js', () => ({ aiManager: { getState: () => ({ embed: true, embedConfigured: true }) } }));

import { initSearchUi, renderAnswer, setLoadedSlotCount, getMinScore, scrollToResultsStart } from '../searchUi.js';
import { parseMinScore, migrateStoredMinScore } from '../minScoreSetting.js';
import { percentText } from '../searchUtils.js';
import { setNamedSlots, slotDomainCache } from '../dictionaryNames.js';

const list = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] as unknown[] };
const store = new Map<string, string>();
let typed = '';

beforeEach(() => {
  list.innerHTML = '';
  store.clear();
  typed = '';
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  vi.stubGlobal('document', { getElementById: (id: string) => (id === 'vectorResultsList' ? list : id === 'numMinScore' ? { value: typed } : null) });
  setLoadedSlotCount(1);
});

const item = (kind: string, extra: Record<string, unknown> = {}) => ({
  slotId: 's1', id: 'i1', kind, name: 'n', reading: '', definition: 'd', synonyms: ['syn'], code: '', category: 'cat',
  examples: ['EXAMPLE'], score: 0.5, probability: kind === 'sense' ? 0.8 : null,
  breakdown: { layers: { L1: 0.4, L4: 1.2 }, similarity: 0.5, weight: 1, layerWeights: {}, rankBefore: 1, rankAfter: 1, margin: null, dictionary: 'D', source: null },
  ...extra,
});
const response = (words: unknown[], similar: unknown[] = [], extra: Record<string, unknown> = {}) => ({ success: true, words, similar, vectors: 'used', alerts: [], ...extra });
const percents = () => [...list.innerHTML.matchAll(/result-card__score"[^>]*>(\d+)%/g)].map((m) => Number(m[1]));

describe('the result list', () => {
  it.each([
    ['sense', 'results_meanings', [80, 50]],
    ['named', 'results_words_in_selection', [50]],
    ['partial', 'results_words_containing', [50]],
  ])('names the sections and shows the number of a %s answer', (kind, heading, numbers) => {
    renderAnswer(response([item(kind)], [item('similar')]));
    expect(list.innerHTML.indexOf(heading)).toBeGreaterThan(-1);
    expect(list.innerHTML.indexOf('results_similar')).toBeGreaterThan(list.innerHTML.indexOf(heading));
    expect(percents()).toEqual(numbers);
    expect(list.innerHTML).toContain('syn');
    expect(list.innerHTML).not.toContain('EXAMPLE');
    // Layers with a share, largest first; the rank is left out when it did not change
    expect(list.innerHTML.indexOf('breakdown_layer_L4 +1.2')).toBeLessThan(list.innerHTML.indexOf('breakdown_layer_L1 +0.4'));
    expect(list.innerHTML).not.toContain('breakdown_rank');
  });

  it('keeps the score numbers in closed details and shows dictionary and source', () => {
    renderAnswer(response([item('sense')]));
    const html = list.innerHTML;
    const details = html.indexOf('<details class="result-card__details">');
    expect(details).toBeGreaterThan(-1);
    expect(html).toContain('<summary>breakdown_details</summary>');
    expect(html.indexOf('breakdown_dictionary')).toBeLessThan(details);
    expect(html.indexOf('breakdown_source')).toBeLessThan(details);
    expect(html.indexOf('breakdown_layer_L4')).toBeGreaterThan(details);
    expect(html.indexOf('breakdown_raw')).toBeGreaterThan(details);
  });

  it.each([[false, 'smooth'], [true, 'auto']])('scrolls only the sidebar area to the list (reduced motion %s)', (matches, behavior) => {
    const scrollTo = vi.fn();
    const area = { scrollTop: 10, getBoundingClientRect: () => ({ top: 100 }), scrollTo };
    Object.assign(list, { closest: () => area, getBoundingClientRect: () => ({ top: 400 }) });
    vi.stubGlobal('window', { matchMedia: () => ({ matches }) });
    scrollToResultsStart();
    expect(scrollTo).toHaveBeenCalledWith({ top: 310, behavior });
  });

  it('keeps the JSON button above the redrawn list, not in the top row', () => {
    const html = readFileSync(new URL('../../components/suggestionSidebar.html', import.meta.url), 'utf8');
    const button = html.indexOf('id="btnCopyAllResults"');
    expect(button).toBeGreaterThan(html.indexOf('id="resultsTools"'));
    expect(button).toBeLessThan(html.indexOf('id="vectorResultsList"'));
  });

  it.each([[0, '0%'], [0.004, '&lt;1%'], [0.0099, '&lt;1%'], [0.01, '1%'], [0.98, '98%']])('shows the score %s as %s', (score, shown) => {
    renderAnswer(response([], [item('similar', { score })]));
    expect(list.innerHTML).toMatch(new RegExp(`result-card__score"[^>]*>${shown}</span>`));
  });

  it('keeps one decimal for the in-editor widget and never shows a positive score as zero', () => {
    expect([0, 0.0004, 0.004, 0.98].map((s) => percentText(s, 1))).toEqual(['0.0%', '<0.1%', '0.4%', '98.0%']);
  });

  it('names the dictionary as its card does, with the file name in the tooltip and in the text only for a shared name', () => {
    // The mocked t() returns the key, so the name is read from the values it was given
    const dictionary = () => list.innerHTML.match(/<span title="([^"]*)">breakdown_dictionary/)?.[1];
    const slot = (id: string, file: string) => ({ id, name: 'pk', filePath: `C:\\dicts\\${file}` });
    slotDomainCache.clear();
    setNamedSlots([slot('s1', 'one.vedict')]);
    slotDomainCache.set('s1', 'general English');
    renderAnswer(response([item('sense')]));
    expect(dictionary()).toBe('one.vedict');
    expect(named.at(-1)).toBe('general English');
    setNamedSlots([slot('s1', 'one.vedict'), slot('s2', 'two.vedict')]);
    slotDomainCache.set('s2', 'general English');
    renderAnswer(response([item('sense')]));
    expect(named.at(-1)).toBe('general English (one.vedict)');
    slotDomainCache.clear();
    setNamedSlots([]);
    renderAnswer(response([item('sense')]));
    expect(named.at(-1)).toBe('D');
  });

  it('leaves out an empty section and gives the hint for missing vectors', () => {
    renderAnswer(response([], [item('similar')], { vectors: 'not-ready' }));
    expect(list.innerHTML).not.toContain('results_meanings');
    expect(list.innerHTML.indexOf('embed_not_ready_hint')).toBeLessThan(list.innerHTML.indexOf('results_similar'));
    renderAnswer(response([], [], { vectors: 'no-dictionary' }));
    expect(list.innerHTML).toContain('slots_all_excluded_hint');
  });

  it('escapes a hostile name, definition and alert', () => {
    const bad = '"><img src=x onerror=1>';
    renderAnswer(
      response([item('sense', { name: bad, definition: bad, synonyms: [bad], category: bad })], [], { alerts: [{ severity: bad, message: bad }] }),
      { id: 'ai', name: bad, description: bad, insertText: bad } as never,
    );
    expect(list.innerHTML).toContain('&lt;img');
    expect(list.innerHTML).not.toContain('<img');
  });
});

describe('the similarity threshold', () => {
  it('is automatic when empty', () => {
    expect(getMinScore()).toBeNull();
    typed = '40';
    expect(getMinScore()).toBe(0.4);
    expect(parseMinScore('0')).toBeNull();
  });

  it('turns a stored old default into automatic once, and keeps other values', () => {
    store.set('vect_min_score_pct', '70');
    expect(migrateStoredMinScore()).toBe(true);
    expect(store.has('vect_min_score_pct')).toBe(false);
    store.set('vect_min_score_pct', '70');
    expect(migrateStoredMinScore()).toBe(false);
    expect(store.get('vect_min_score_pct')).toBe('70');
    store.clear();
    store.set('vect_min_score_pct', '60');
    migrateStoredMinScore();
    expect(store.get('vect_min_score_pct')).toBe('60');
  });
});

describe('what changes under a drawn answer', () => {
  it('draws the cards again when a dictionary name arrives', () => {
    const target = new EventTarget();
    vi.stubGlobal('window', target);
    initSearchUi();
    slotDomainCache.delete('s1');
    setNamedSlots([{ id: 's1', name: 'file-name', filePath: 'C:/x/kb.json' }]);
    renderAnswer(response([item('sense')]));
    named.length = 0;
    slotDomainCache.set('s1', 'medicine');
    target.dispatchEvent(new Event('app:dictionaryNamesChanged'));
    expect(named).toEqual(['medicine']);
    slotDomainCache.delete('s1');
  });

  it('says that the engine is missing, also when nothing was found', () => {
    renderAnswer(response([], [], { vectors: 'no-engine' }));
    expect(list.innerHTML).toContain('data-i18n="vector_engine_missing_hint"');
    expect(list.innerHTML).not.toContain('slots_all_excluded_hint');
    renderAnswer(response([item('named')], [], { vectors: 'no-engine' }));
    expect(list.innerHTML).toContain('vector_engine_missing_hint');
  });
});
