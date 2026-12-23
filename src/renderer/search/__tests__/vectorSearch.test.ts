import { describe, it, expect, vi, beforeEach } from 'vitest';

const ui = { rendered: [] as any[], skeletons: 0, scrolls: 0, limit: 5, minScore: null as number | null };
const ai = { sources: { vector: true, llm: false }, generator: 'none', suggestion: null as any };
const llm = { vectorizer: 'local', encode: vi.fn() };
const slots = { settings: {} as Record<string, unknown>, signature: 'a' };

vi.mock('../searchUi.js', () => ({
  initSearchUi: () => {},
  setVectorIconActive: () => {},
  getSearchLimit: () => ui.limit,
  getMinScore: () => ui.minScore,
  showSearching: () => { ui.skeletons++; },
  scrollToResultsStart: () => { ui.scrolls++; },
  renderAnswer: (response: any, suggestion: any) => { ui.rendered.push({ response, suggestion }); },
}));
vi.mock('../dictionaryWeights.js', () => ({
  dictionarySettings: () => slots.settings,
  loadedDictionarySignature: () => slots.signature,
  WEIGHTS_CHANGED_EVENT: 'w',
}));
vi.mock('../slotFilters.js', () => ({ SLOT_FILTERS_CHANGED_EVENT: 'f' }));
vi.mock('../searchLocalAi.js', () => ({ initLocalAiWorker: () => {} }));
vi.mock('../searchProviders.js', () => ({ fetchAiSuggestions: vi.fn(() => Promise.resolve(ai.suggestion)) }));
vi.mock('../searchWidget.js', () => ({ showMonacoWidget: vi.fn() }));
vi.mock('../../editor/ui/contextMenuManager.js', () => ({ removeContextMenu: () => {} }));
vi.mock('../../core/aiAccess.js', () => ({ knowledgeSources: () => ai.sources, canUseEmbedding: () => ai.sources.vector }));
vi.mock('../adapterRegistry.js', () => ({
  adapterRegistry: { getActiveVectorizerId: () => llm.vectorizer, getActiveGeneratorId: () => ai.generator, getActiveVectorizer: () => llm },
}));

const answer = (name: string, extra: Record<string, unknown> = {}) => ({ success: true, kind: 'word', words: [{ name }], similar: [], vectors: 'used', alerts: [], tookMs: 1, ...extra });

let calls: { request: any; resolve: (a: any) => void }[];
let mod: typeof import('../vectorSearch.js');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  calls = [];
  Object.assign(ui, { rendered: [], skeletons: 0, scrolls: 0, limit: 5, minScore: null });
  Object.assign(ai, { sources: { vector: true, llm: false }, generator: 'none', suggestion: null });
  Object.assign(slots, { settings: {}, signature: 'a' });
  llm.vectorizer = 'local';
  llm.encode = vi.fn(() => Promise.resolve([1, 0]));
  vi.stubGlobal('localStorage', { getItem: () => 'true', setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('window', { engineAPI: { search: (request: any) => new Promise((resolve) => calls.push({ request, resolve })) } });
  vi.resetModules();
  mod = await import('../vectorSearch.js');
});

describe('searchSelection', () => {
  it('scrolls to the results for a search of the user, not for a re-send or the menu chips', async () => {
    const chips = mod.peekSelection({ text: 'w' });
    await tick();
    calls[0].resolve(answer('w'));
    await chips;
    expect(ui.scrolls).toBe(0);
    await mod.searchSelection({ text: 'w' });
    expect(ui.scrolls).toBe(1);
    mod.resendLastSearch();
    await tick();
    calls[1].resolve(answer('w'));
    await tick();
    expect(ui.rendered).toHaveLength(2);
    expect(ui.scrolls).toBe(1);
  });

  it('shows only the answer of the newest request and ignores a superseded one', async () => {
    const first = mod.searchSelection({ text: 'one' });
    const second = mod.searchSelection({ text: 'two' });
    calls[1].resolve(answer('two'));
    calls[0].resolve(answer('one'));
    expect(await first).toBeNull();
    expect(((await second) as any).words[0].name).toBe('two');
    const third = mod.searchSelection({ text: 'three' });
    calls[2].resolve(answer('', { superseded: true }));
    await tick();
    calls[3].resolve(answer('', { superseded: true }));
    expect(await third).toBeNull();
    expect(ui.rendered.map((r) => r.response.words[0].name)).toEqual(['two']);
  });

  it('sends the text, the context cut to 10,000 characters, and the values of the stores', () => {
    ui.minScore = 0.4;
    slots.settings = { s1: { weight: 2, minSimilarity: 0.5, limit: 3 } };
    void mod.searchSelection({ text: 'w', before: 'a'.repeat(5) + 'b'.repeat(10000), after: 'c'.repeat(10000) + 'd' });
    const { request } = calls[0];
    expect(request).toEqual({ text: 'w', before: 'b'.repeat(10000), after: 'c'.repeat(10000), limit: 5, useVectors: true, minSimilarity: 0.4, dictionaries: slots.settings });
  });

  it('makes one request for one selection', async () => {
    const sidebar = mod.searchSelection({ text: 'w' });
    void mod.searchSelection({ text: 'w' });
    const chips = mod.peekSelection({ text: 'w' });
    calls[0].resolve(answer('w'));
    await sidebar;
    await chips;
    expect(calls).toHaveLength(1);
  });

  it('sends the last request again with the new values, without the loading state', async () => {
    const first = mod.searchSelection({ text: 'w' });
    calls[0].resolve(answer('w'));
    await first;
    ui.limit = 10;
    mod.resendLastSearch();
    mod.resendLastSearch();
    await tick();
    expect(calls).toHaveLength(2);
    expect(calls[1].request.limit).toBe(10);
    expect(ui.skeletons).toBe(1);
  });

  it('shows the dictionary results first and adds the cloud suggestion when it arrives', async () => {
    let arrive!: (s: unknown) => void;
    ai.sources = { vector: true, llm: true };
    ai.generator = 'gemini';
    ai.suggestion = new Promise((resolve) => { arrive = resolve; });
    const first = mod.searchSelection({ text: 'w' });
    calls[0].resolve(answer('w'));
    await first;
    expect(ui.rendered.map((r) => r.suggestion)).toEqual([null]);
    arrive({ name: 'S' });
    await tick();
    expect(ui.rendered[1].suggestion).toEqual({ name: 'S' });
  });

  it('drops a suggestion that arrives after a newer selection', async () => {
    let arrive!: (s: unknown) => void;
    ai.sources = { vector: true, llm: true };
    ai.generator = 'claude';
    ai.suggestion = new Promise((resolve) => { arrive = resolve; });
    const first = mod.searchSelection({ text: 'old' });
    calls[0].resolve(answer('old'));
    await first;
    ai.suggestion = null;
    void mod.searchSelection({ text: 'new' });
    arrive({ name: 'S' });
    await tick();
    expect(ui.rendered).toHaveLength(1);
  });
});

describe('the sidebar and the menu chips', () => {
  it('asks once more when the answer of the newest sidebar search was dropped', async () => {
    const sidebar = mod.searchSelection({ text: 'w' });
    calls[0].resolve(answer('', { superseded: true }));
    await tick();
    expect(calls).toHaveLength(2);
    calls[1].resolve(answer('w'));
    expect(((await sidebar) as any).words[0].name).toBe('w');
    expect(ui.rendered).toHaveLength(1);
  });

  it('waits for the newest sidebar search before the chips ask', async () => {
    void mod.searchSelection({ text: 'one' });
    const chips = mod.peekSelection({ text: 'p' });
    void mod.searchSelection({ text: 'two' });
    calls[0].resolve(answer('one'));
    await tick();
    expect(calls).toHaveLength(2);
    calls[1].resolve(answer('two'));
    await tick();
    expect(calls).toHaveLength(3);
    calls[2].resolve(answer('p'));
    expect(((await chips) as any).words[0].name).toBe('p');
    expect(ui.rendered.map((r) => r.response.words[0].name)).toEqual(['two']);
  });
});

describe('the vector of an LLM', () => {
  beforeEach(() => {
    ai.sources = { vector: true, llm: true };
    llm.vectorizer = 'llm-embed-gemini';
  });

  it('is asked once for one text, also by two requests at the same time and after a change of a filter', async () => {
    void mod.searchSelection({ text: 'w' });
    ui.limit = 10;
    const second = mod.searchSelection({ text: 'w' });
    await tick();
    calls[1].resolve(answer('w'));
    calls[0].resolve(answer('w'));
    await second;
    ui.limit = 20;
    mod.resendLastSearch();
    await tick();
    await tick();
    expect(llm.encode).toHaveBeenCalledTimes(1);
    expect(calls[2].request.vector).toEqual([1, 0]);
  });

  it('is asked again after a failure', async () => {
    llm.encode = vi.fn().mockRejectedValueOnce(new Error('quota')).mockResolvedValue([0, 1]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    void mod.searchSelection({ text: 'w' });
    await tick();
    calls[0].resolve(answer('w'));
    ui.limit = 10;
    void mod.searchSelection({ text: 'w' });
    await tick();
    expect(llm.encode).toHaveBeenCalledTimes(2);
    expect(calls[1].request.vector).toEqual([0, 1]);
  });
});

describe('selectionWithContext', () => {
  const doc = 'x'.repeat(19999) + ' word ' + 'y'.repeat(20000);
  const editor = {
    getSelection: () => ({ startLineNumber: 1, startColumn: 20001, endLineNumber: 1, endColumn: 20005 }),
    getModel: () => ({
      getOffsetAt: (p: any) => p.column - 1,
      getPositionAt: (o: number) => ({ lineNumber: 1, column: Math.min(o, doc.length) + 1 }),
      getValueInRange: (r: any) => doc.slice(r.startColumn - 1, r.endColumn - 1),
    }),
  };

  it('takes 10,000 characters on each side of the editor selection', () => {
    expect(mod.selectionWithContext('word', editor)).toEqual({ text: 'word', before: `${'x'.repeat(9999)} `, after: ` ${'y'.repeat(9999)}` });
  });

  it('takes no context for text that is not the selection', () => {
    expect(mod.selectionWithContext('other', editor)).toEqual({ text: 'other', before: '', after: '' });
  });
});

describe('a selection that starts or ends inside a word', () => {
  // One line: offsets and columns differ by one
  const editorOn = (doc: string, from: number, to: number) => {
    let selection = { startLineNumber: 1, startColumn: from + 1, endLineNumber: 1, endColumn: to + 1 };
    const model = {
      getOffsetAt: (p: any) => p.column - 1,
      getPositionAt: (o: number) => ({ lineNumber: 1, column: Math.min(o, doc.length) + 1 }),
      getValueInRange: (r: any) => doc.slice(r.startColumn - 1, r.endColumn - 1),
      getVersionId: vi.fn(() => 1),
    };
    return { model, getModel: () => model, getSelection: () => selection, setSelection: vi.fn((r: typeof selection) => { selection = r; }) };
  };
  const searched = (doc: string, part: string) => {
    const from = doc.indexOf(part);
    return mod.selectionWithContext(part.trim(), editorOn(doc, from, from + part.length));
  };
  const doc = "I open a savings account, don't I";

  it.each([
    ['pen a', 'open a', 'I ', " savings account, don't I"],
    ['a sav', 'a savings', 'I open ', " account, don't I"],
    ['pen a sa', 'open a savings', 'I ', " account, don't I"],
    ['on', "don't", 'I open a savings account, ', ' I'],
  ])('searches the whole words for "%s"', (part, text, before, after) => {
    expect(searched(doc, part)).toMatchObject({ text, before, after });
  });

  it.each(['open a savings', 'open ', ' a '])('leaves whole words as they are ("%s")', (part) => {
    const result = searched(doc, part);
    expect(result.text).toBe(part.trim());
    expect(result).not.toHaveProperty('target');
  });

  it.each([['日本語の文章です', '本語の文'], ['これはopenです', 'はopenで'], ['한국어 문장', '국어 문'], ['ภาษาไทย', 'ษาไ']])('never widens across a script without spaces (%s)', (text, part) => {
    expect(searched(text, part).text).toBe(part);
  });

  it('searches "account," as it is, and an insert keeps the comma', async () => {
    const { planInsert } = await import('../searchTarget.js');
    const result = searched(doc, 'account,');
    expect(result.text).toBe('account,');
    expect(result).not.toHaveProperty('target');
    expect(planInsert('account,', 'bank', { kind: 'sense' })).toEqual({ start: 0, end: 7, text: 'bank' });
  });

  it.each([
    [' word ', 'term', 'sense', ' term '],
    ['e.g.', 'for example', 'sense', 'for example'],
    ['e.g.,', 'for example', 'sense', 'for example,'],
    ['(U.S.)', 'United States', 'named', '(United States)'],
    ['e.g.', 'e.g.', 'sense', 'e.g.'],
    ['C#', 'C#', 'sense', 'C#'],
    ['「高血圧」、', '血圧', 'sense', '「血圧」、'],
    ['savings account.', 'bank', 'sense', 'savings account bank.'],
    ['savings account', 'deposit account', 'sense', 'deposit account'],
    ['高血圧の治療。', '高血圧', 'named', '高血圧の治療高血圧。'],
  ])('inserting over "%s" gives the expected text', async (selected, text, kind, expected) => {
    const { planInsert } = await import('../searchTarget.js');
    const plan = planInsert(selected, text, { kind, name: text });
    expect(selected.slice(0, plan.start) + plan.text + selected.slice(plan.end)).toBe(expected);
  });

  it('widens only the Latin word inside Japanese text', () => {
    expect(searched('これはopenです', 'pe').text).toBe('open');
  });

  it('replaces the widened words on insert, unless the selection or the document changed', async () => {
    const { selectSearchedRange } = await import('../searchTarget.js');
    const editor = editorOn(doc, 3, 6);
    const { target } = mod.selectionWithContext('pen', editor) as any;
    selectSearchedRange(target, editor);
    expect(editor.setSelection).toHaveBeenCalledWith({ startLineNumber: 1, startColumn: 3, endLineNumber: 1, endColumn: 7 });
    editor.setSelection.mockClear();
    selectSearchedRange(target, editor);
    editor.model.getVersionId.mockReturnValue(2);
    editor.setSelection(target.from);
    editor.setSelection.mockClear();
    selectSearchedRange(target, editor);
    expect(editor.setSelection).not.toHaveBeenCalled();
  });
});
