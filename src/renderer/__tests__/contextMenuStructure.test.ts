import { beforeEach, describe, expect, it, vi } from 'vitest';

// The editor right-click menu: one component, the order decided by the owner (provisional, 20261127).
// Runs in the node environment, so the DOM is a minimal stub; icons and texts are replaced by their keys.
type Stub = {
  tag: string;
  className: string;
  title: string;
  innerHTML: string;
  textContent: string;
  disabled: boolean;
  children: Stub[];
  attrs: Record<string, string>;
  appendChild: (c: Stub) => Stub;
  setAttribute: (k: string, v: string) => void;
  addEventListener: (type: string, listener: (e: { stopPropagation: () => void; detail?: number }) => void) => void;
  click: (detail?: number) => void;
  insertAdjacentHTML: (where: string, html: string) => void;
  prepend: (...c: Stub[]) => void;
  isConnected: boolean;
};

const make = (tag: string): Stub => {
  const el: Stub = {
    tag,
    className: '',
    title: '',
    innerHTML: '',
    textContent: '',
    disabled: false,
    children: [],
    attrs: {},
    isConnected: true,
    prepend(...c) {
      el.children.unshift(...c);
    },
    appendChild(c) {
      el.children.push(c);
      return c;
    },
    setAttribute(k, v) {
      el.attrs[k] = v;
    },
    addEventListener(type, listener) {
      if (type === 'click') el.click = (detail) => listener({ stopPropagation() {}, detail });
    },
    click() {},
    insertAdjacentHTML(_where, html) {
      el.innerHTML += html;
    }
  };
  return el;
};

const state = {
  llmBlocker: 'llm_off' as string | null,
  knowledgeBlocker: 'embed_off' as string | null,
  hasDictionary: false,
  matches: [] as Array<{ name: string; definition: string; slotId?: string; kind?: string; partOfSpeech?: string }>,
  googleOn: true,
  canUndo: false,
  canRedo: false
};

vi.mock('../core/icons', () => ({
  icons: { copy: 'ICON_COPY', cut: 'ICON_CUT', paste: 'ICON_PASTE', search: 'ICON_SEARCH', google: 'ICON_GOOGLE', plus: 'ICON_PLUS', settings: 'ICON_GEAR', externalLink: 'ICON_EXTERNAL', arrowRight: 'ICON_RIGHT', arrowUp: 'ICON_UP' }
}));
vi.mock('../core/i18n', () => ({ t: (key: string, params?: { label?: string }) => (params?.label ? `${key}:${params.label}` : key) }));
vi.mock('../editor/core/editorCore', () => ({ insertTextIntoEditor: vi.fn() }));
vi.mock('../search/vectorSearch', () => ({
  triggerSearchAndRender: vi.fn(async () => ({ words: state.matches })),
  peekSelection: vi.fn(async () => ({ words: state.matches })),
  selectionWithContext: (text: string) => ({ text, before: '', after: '' })
}));
vi.mock('../search/searchTarget', () => ({ selectSearchedRange: vi.fn(), selectInsertRange: (text: string) => text }));
vi.mock('../ui/ai/chatPlacement', () => ({ selectSidebarTab: vi.fn() }));
vi.mock('../search/dictionary', () => ({
  hasKnowledgeDictionary: () => state.hasDictionary
}));
vi.mock('../search/dictionaryNames', () => ({
  dictionaryDisplayName: (slotId: string) => ({ a: 'general English', b: 'medicine' } as Record<string, string>)[slotId] ?? ''
}));
vi.mock('../core/aiAccess', () => ({
  knowledgeSearchBlocker: () => state.knowledgeBlocker,
  llmChatBlocker: () => state.llmBlocker
}));
vi.mock('../editor/ui/addInfoForm', () => ({ openAddInfoForm: vi.fn() }));
vi.mock('../core/externalActions', () => ({
  isGoogleSearchEnabled: () => state.googleOn,
  openGoogleSearch: vi.fn(),
  openLlmChat: vi.fn()
}));

/** The visible name of a menu entry: the first span that is not an icon. */
const labelOf = (el: Stub): string => {
  if (el.textContent) return el.textContent;
  const spans = [...el.innerHTML.matchAll(/<span([^>]*)>([^<]*)<\/span>/g)].filter(
    (m) => !/material-symbols|external-action-icon/.test(m[1])
  );
  const plain = spans.map((m) => m[2]).find((s) => s.trim());
  return plain ?? el.innerHTML.trim();
};

/** The words of the candidate list, without its heading. */
const groupsOf = (list: Stub): Stub[] => list.children.filter((c) => c.className === 'candidate-group');

/** The menu as a list: 'sep' for a line, a string for one entry, an array for a row. */
const outline = (menu: Stub): Array<string | string[]> =>
  menu.children.map((c) => {
    if (c.className.includes('custom-context-menu-separator')) return 'sep';
    if (c.className.includes('custom-context-menu-row')) return c.children.map(labelOf);
    if (c.className.includes('pill-quick-candidates')) return 'candidates:' + groupsOf(c).map((g) => g.children[0].textContent).join(',');
    return labelOf(c);
  });

const build = async (selectedText: string) => {
  const { buildPatternAMenu } = await import('../editor/ui/contextMenuBuilders.js');
  const menu = buildPatternAMenu({ selectedText, onDismiss: () => {}, onChips: () => {} }) as unknown as Stub;
  // The chips come in when the search has answered
  await new Promise((resolve) => setTimeout(resolve, 0));
  return menu;
};

beforeEach(() => {
  Object.assign(state, { llmBlocker: 'llm_off', knowledgeBlocker: 'embed_off', hasDictionary: false, matches: [], googleOn: true, canUndo: false, canRedo: false });
  vi.stubGlobal('document', { createElement: (tag: string) => make(tag), getElementById: () => null });
  vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve('x'), writeText: vi.fn() } });
  vi.stubGlobal('window', {
    monacoEditorInstance: { getModel: () => ({ canUndo: () => state.canUndo, canRedo: () => state.canRedo }), getValue: () => 'all text' },
    dispatchEvent: vi.fn()
  });
});

describe('editor right-click menu', () => {
  it('without a selection: Copy All | Paste | Select All, Undo | Redo, the right panel | gear', async () => {
    expect(outline(await build(''))).toEqual([
      ['ctx_copy_all', 'menu_edit_paste', 'menu_edit_select_all'],
      'sep',
      ['menu_edit_undo', 'menu_edit_redo'],
      ['ctx_right_panel_hide', 'ICON_GEAR']
    ]);
  });

  it('with a selection: Cut | Copy | Paste, Select All, Knowledge | AI Chat, Google | Add info, Undo | Redo, panel | gear', async () => {
    expect(outline(await build('abstract'))).toEqual([
      ['menu_edit_cut', 'menu_edit_copy', 'menu_edit_paste'],
      'menu_edit_select_all',
      'sep',
      ['ctx_knowledge_short', 'ctx_chat_setup'],
      ['action_google_search', 'ctx_add_info_label'],
      'sep',
      ['menu_edit_undo', 'menu_edit_redo'],
      ['ctx_right_panel_hide', 'ICON_GEAR']
    ]);
  });

  it('puts the dictionary candidates first, only when the dictionary has a match', async () => {
    state.hasDictionary = true;
    state.matches = [{ name: 'hypertension', definition: 'high blood pressure' }];
    const withMatch = outline(await build('abstract'));
    expect(withMatch[0]).toBe('candidates:hypertension');
    expect(withMatch[1]).toBe('sep');
    state.matches = [];
    expect(String(outline(await build('abstract'))[0])).not.toContain('candidates');
  });

  it('never shows the candidates without a selection', async () => {
    state.hasDictionary = true;
    state.matches = [{ name: 'hypertension', definition: '' }];
    expect(String(outline(await build(''))[0])).not.toContain('candidates');
  });

  it('escapes a hostile definition and keeps at most five', async () => {
    state.hasDictionary = true;
    state.matches = Array.from({ length: 7 }, (_v, i) => ({ name: `<img ${i}>`, definition: '"><script>', partOfSpeech: '<b>' }));
    const groups = groupsOf((await build('abstract')).children[0]);
    expect(groups).toHaveLength(5);
    // The word is set as text, never as HTML
    expect(groups[0].children[0].innerHTML).toBe('');
    // WHY textContent and a case-insensitive tag check: the HTML tags are not case-sensitive
    expect(groups[0].children[1].innerHTML).not.toMatch(/<\/?(b|script)\b/i);
  });

  it('shows a word once with a row per meaning, and no row can change the text', async () => {
    const { insertTextIntoEditor } = await import('../editor/core/editorCore.js');
    vi.mocked(insertTextIntoEditor).mockClear();
    state.hasDictionary = true;
    state.matches = [
      { name: 'bank', definition: 'a company for money', partOfSpeech: 'noun' },
      { name: 'bank', definition: 'the side of a river' }
    ];
    const groups = groupsOf((await build('abstract')).children[0]);
    expect(groups).toHaveLength(1);
    expect(groups[0].children.map((c) => c.className)).toEqual(['chip-title', 'candidate-meaning', 'candidate-meaning']);
    expect(groups[0].children[1].innerHTML).toBe('<span class="candidate-pos">noun</span> a company for money');
    expect(groups[0].children.every((c) => c.tag === 'div')).toBe(true);
    expect(insertTextIntoEditor).not.toHaveBeenCalled();
  });

  it('cuts the exact selection, and only after the clipboard holds it', async () => {
    const { insertTextIntoEditor } = await import('../editor/core/editorCore.js');
    const model = { getVersionId: () => 1, getValueInRange: () => ' word ', canUndo: () => false, canRedo: () => false };
    const editor = { getModel: () => model, getSelection: () => ({}), setSelection: vi.fn() };
    vi.stubGlobal('window', { monacoEditorInstance: editor, dispatchEvent: vi.fn() });
    for (const [write, removed] of [[() => Promise.reject(new Error('denied')), 0], [() => Promise.resolve(), 1]] as const) {
      const writeText = vi.fn(write);
      vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve('x'), writeText } });
      vi.mocked(insertTextIntoEditor).mockClear();
      (await build('word')).children[0].children[0].click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(writeText).toHaveBeenCalledWith(' word ');
      expect(insertTextIntoEditor).toHaveBeenCalledTimes(removed);
    }
  });

  it('opens a closed panel at its own width and shows the results tab for Knowledge', async () => {
    const { selectSidebarTab } = await import('../ui/ai/chatPlacement.js');
    const expand = vi.fn();
    state.knowledgeBlocker = null;
    vi.stubGlobal('document', {
      createElement: (tag: string) => make(tag),
      getElementById: (id: string) => (id === 'btnRailExpand' ? { click: expand } : { classList: { contains: () => true } })
    });
    (await build('abstract')).children[3].children[0].click();
    expect(expand).toHaveBeenCalledTimes(1);
    expect(selectSidebarTab).toHaveBeenCalledWith('collection');
    expect(window.dispatchEvent).not.toHaveBeenCalled();
  });

  it('has no layout button without candidates', async () => {
    state.hasDictionary = true;
    const menu = await build('abstract');
    expect(menu.children[0].className).toContain('custom-context-menu-row');
  });

  it('switches the candidates layout and stores it without a new search, and uses it at the next opening', async () => {
    const { peekSelection, triggerSearchAndRender } = await import('../search/vectorSearch.js');
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
    state.hasDictionary = true;
    state.matches = [{ name: 'hypertension', definition: 'd' }];
    const onDismiss = vi.fn();
    const onChips = vi.fn();
    const { buildPatternAMenu } = await import('../editor/ui/contextMenuBuilders.js');
    const menu = buildPatternAMenu({ selectedText: 'abstract', onDismiss, onChips }) as unknown as Stub & { candidatesLayout: string };
    await new Promise((resolve) => setTimeout(resolve, 0));
    const [heading, button] = menu.children[0].children[0].children;
    expect(heading.className).toBe('candidates-heading');
    expect(button.className).toContain('candidates-layout-button');
    expect(button.innerHTML).toBe('ICON_UP');
    // The group is named by the text alone, not by the row with the button
    expect(menu.children[0].attrs['aria-labelledby']).toBe(heading.attrs.id);
    expect(menu.candidatesLayout).toBe('right');
    expect(button.title).toBe('ctx_candidates_show_above');
    expect(button.attrs['aria-label']).toBe('ctx_candidates_show_above');
    vi.mocked(peekSelection).mockClear();
    vi.mocked(triggerSearchAndRender).mockClear();
    button.click();
    expect(menu.candidatesLayout).toBe('above');
    expect(stored.get('vect_context_candidates_layout')).toBe('above');
    expect(button.title).toBe('ctx_candidates_show_right');
    expect(button.innerHTML).toBe('ICON_RIGHT');
    expect(onChips).toHaveBeenCalledTimes(2);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(peekSelection).not.toHaveBeenCalled();
    expect(triggerSearchAndRender).not.toHaveBeenCalled();
    expect(((await build('abstract')) as unknown as { candidatesLayout: string }).candidatesLayout).toBe('above');
  });

  it.each([
    ['one dictionary', ['a', 'a'], 'results_meanings|general English'],
    ['several dictionaries, in order of appearance', ['b', 'a', 'b'], 'results_meanings|medicine|general English'],
    ['no known name', ['x'], 'results_meanings'],
  ])('heads the candidates with %s, in both layouts', async (_name, slots, text) => {
    state.hasDictionary = true;
    state.matches = slots.map((slotId) => ({ name: 'n', definition: '', slotId }));
    for (const layout of ['above', 'right']) {
      vi.stubGlobal('localStorage', { getItem: () => layout });
      const list = (await build('abstract')).children[0];
      const heading = list.children[0].children[0];
      expect(heading.tag).toBe('div');
      expect(heading.textContent).toBe(text.replaceAll('|', 'breakdown_separator'));
      expect(heading.title).toBe(heading.textContent);
      expect(list.attrs['aria-labelledby']).toBe(heading.attrs.id);
    }
  });

  it('has no heading without candidates', async () => {
    state.hasDictionary = true;
    expect(JSON.stringify((await build('abstract')).children.map((c) => c.className))).not.toContain('candidates');
  });

  it('drops the Google entry while the Google search setting is Off', async () => {
    state.googleOn = false;
    expect(outline(await build('abstract'))).not.toContain('action_google_search');
  });

  it('makes Knowledge inactive with the reason as the tooltip, and both entries usable when allowed', async () => {
    state.knowledgeBlocker = 'no_dictionary';
    const blocked = (await build('abstract')).children[3].children;
    expect(blocked[0].disabled).toBe(true);
    expect(blocked[0].title).toBe('ai_suggest_reason_no_dictionary');
    state.llmBlocker = null;
    state.knowledgeBlocker = null;
    const open = (await build('abstract')).children[3].children;
    expect(open.map((b) => b.disabled)).toEqual([false, false]);
    expect(labelOf(open[1])).toBe('ctx_chat_short');
    expect(open[1].title).toBe('ctx_llm_chat_rewrite');
  });

  it.each([['llm_off', 'ctx_chat_setup_tip_off'], ['no_provider', 'ctx_chat_setup_tip_no_provider']])('offers to set up the AI chat (%s) and only opens its settings', async (blocker, reason) => {
    const { openLlmChat } = await import('../core/externalActions.js');
    vi.mocked(openLlmChat).mockClear();
    state.llmBlocker = blocker;
    vi.stubGlobal('CustomEvent', class { constructor(public type: string, public init: { detail: unknown }) {} });
    const entry = (await build('abstract')).children[3].children[1];
    expect(entry.disabled).toBe(false);
    expect(labelOf(entry)).toBe('ctx_chat_setup');
    expect(entry.title).toBe(reason);
    expect(entry.className).not.toContain('quiet');
    entry.click();
    expect(vi.mocked(window.dispatchEvent).mock.calls[0][0]).toMatchObject({ type: 'app:openSettings', init: { detail: { tab: 'tabEditor', card: 'grp_llm_assistant' } } });
    expect(openLlmChat).not.toHaveBeenCalled();
  });

  it.each([
    ['text', () => Promise.resolve('x'), false, ''],
    ['no text', () => Promise.resolve(''), true, 'ctx_paste_empty'],
    ['an unreadable clipboard', () => Promise.reject(new Error('denied')), false, ''],
  ])('sets Paste for %s', async (_name, readText, disabled, title) => {
    vi.stubGlobal('navigator', { clipboard: { readText, writeText: vi.fn() } });
    const paste = (await build('abstract')).children[0].children[2];
    expect([paste.disabled, paste.title]).toEqual([disabled, title]);
  });

  it('opens with Paste usable and changes only its state when the clipboard answers later', async () => {
    let answer: (text: string) => void = () => {};
    vi.stubGlobal('navigator', { clipboard: { readText: () => new Promise<string>((resolve) => { answer = resolve; }), writeText: vi.fn() } });
    const menu = await build('abstract');
    const paste = menu.children[0].children[2];
    const before = outline(menu);
    expect(paste.disabled).toBe(false);
    answer('');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(paste.disabled).toBe(true);
    expect(outline(menu)).toEqual(before);
  });

  it('makes Undo and Redo inactive while there is nothing to undo or redo', async () => {
    const row = (await build('')).children[2].children;
    expect(row.map((b) => b.disabled)).toEqual([true, true]);
    expect(row.map((b) => b.title)).toEqual(['ctx_undo_empty', 'ctx_redo_empty']);
    state.canUndo = true;
    state.canRedo = true;
    expect((await build('')).children[2].children.map((b) => b.disabled)).toEqual([false, false]);
  });

  it('ends with the gear at the right of the panel row, named by its tooltip and accessible name', async () => {
    const menu = await build('');
    const gearRow = menu.children[menu.children.length - 1];
    const gear = gearRow.children[1];
    expect(gear.title).toBe('ctx_open_settings');
    expect(gear.attrs['aria-label']).toBe('ctx_open_settings');
    expect(gear.innerHTML).toBe('ICON_GEAR');
  });
});
