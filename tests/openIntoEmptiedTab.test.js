import { beforeEach, describe, expect, it, vi } from 'vitest';

const writes = vi.hoisted(() => []);
const shown = vi.hoisted(() => []);

function fakeModel(initial, languageId = 'markdown') {
  let value = initial;
  let language = languageId;
  let listener = () => {};
  return {
    getValue: () => value,
    setValue: (v) => { value = v; listener({ changes: [{ text: v }] }); },
    onDidChangeContent: (fn) => { listener = fn; },
    getLanguageId: () => language,
    setLanguage: (id) => { language = id; },
    dispose() {}
  };
}

vi.mock('../src/renderer/editor/core/editorCore.js', () => ({
  getMonaco: () => ({ editor: { createModel: fakeModel, setModelLanguage: (model, id) => model.setLanguage(id) } }),
  getEditorInstance: () => ({ setModel() {}, focus() {}, saveViewState: () => null, restoreViewState() {}, updateOptions() {} })
}));
vi.mock('../src/renderer/editor/io/tabCommit.js', () => ({
  commitTabToFile: async (tab) => {
    writes.push([tab.filePath, tab.model.getValue()]);
    return { ok: true };
  }
}));
vi.mock('../src/renderer/editor/io/draftStore.js', () => ({
  scheduleDraft: vi.fn(), discardDraft: vi.fn(), renewDraft: vi.fn(), writeDraft: vi.fn()
}));
vi.mock('../src/renderer/editor/tabs/tabManager.js', async () => ({
  ...(await import('../src/renderer/editor/tabs/tabState.js')),
  renderTabs: vi.fn()
}));
vi.mock('../src/renderer/editor/ui/statusBarManager.js', () => ({
  updateStatusBar: vi.fn(),
  setDocumentFormat: ({ encoding = 'UTF-8' } = {}) => shown.push(encoding)
}));
vi.mock('../src/renderer/editor/monitor/memoryMonitor.js', () => ({ initMemoryMonitor: vi.fn() }));
vi.mock('../src/renderer/editor/io/fileIO.js', () => ({ saveTextToFile: vi.fn() }));
vi.mock('../src/renderer/editor/io/bundleManager.js', () => ({}));
vi.mock('../src/renderer/core/i18n.js', () => ({ t: (key) => key }));
vi.mock('../src/renderer/ui/notifications/toastManager.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/renderer/ui/notifications/confirmModal.js', () => ({ showChoiceModal: vi.fn() }));
vi.mock('../src/renderer/ui/notifications/closeGuard.js', () => ({ confirmClose: vi.fn() }));
vi.mock('../src/renderer/ui/settings/settingsState.js', () => ({ syncSettingsToBackend: vi.fn() }));

vi.stubGlobal('window', { addEventListener: () => {}, dispatchEvent: () => {} });
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
vi.stubGlobal('document', { getElementById: () => null });

await import('../src/renderer/editor/editorManager.js');
const { editorEvents } = await import('../src/renderer/editor/core/editorEvents.js');
const { createNewTab, switchTab, tabs, getActiveTab, openDocument } = await import('../src/renderer/editor/tabs/tabState.js');

const open = (text, fileName) => editorEvents.emit('setEditorContentRequest', { text, fileName });

beforeEach(() => {
  writes.length = 0;
  tabs.length = 0;
});

describe('opening a file while the active tab is empty', () => {
  it('never writes the opened text into the path of an emptied tab', () => {
    const old = createNewTab('old.md', '', 'C:\\docs\\old.md');
    switchTab(old.id);

    open('other\ntext', 'other.md');

    expect(writes).toEqual([]);
    expect(old.model.getValue()).toBe('');
    expect(tabs.map((tab) => [tab.title, tab.filePath])).toEqual([['old.md', 'C:\\docs\\old.md'], ['other.md', null]]);
  });

  it('still reuses an empty tab that has no file', () => {
    switchTab(createNewTab('blank.md', '').id);

    open('text', 'other.md');

    expect(tabs).toHaveLength(1);
    expect(tabs[0].model.getValue()).toBe('text');
  });

  it('gives a reused empty tab the language of the opened file name', () => {
    switchTab(createNewTab('blank.md', '').id);

    open('text', 'notes.txt');

    expect(tabs).toHaveLength(1);
    expect(tabs[0].title).toBe('notes.txt');
    expect(tabs[0].model.getLanguageId()).toBe('plaintext');
  });
});

describe('openDocument', () => {
  const file = (content, keepsPath = true) => ({ content, fileName: 'a.md', filePath: 'C:\docs\a.md', keepsPath });

  it('switches to the tab of a file already open and reloads it without marking it changed', () => {
    const first = openDocument(file('one'));
    switchTab(createNewTab('b.md', 'b').id);

    openDocument(file('two'));

    expect(tabs).toHaveLength(2);
    expect(getActiveTab()).toBe(first);
    expect(first.model.getValue()).toBe('two');
    expect(first.isDirty).toBe(false);
    expect(writes).toEqual([]);
  });

  it('keeps the text of a changed tab', () => {
    const first = openDocument(file('one'));
    first.isDirty = true;

    openDocument(file('two'));

    expect(first.model.getValue()).toBe('one');
  });

  it('gives no path to a file that does not keep it', () => {
    expect(openDocument(file('x', false)).filePath).toBeNull();
  });

  it('shows the encoding of the tab switched to', () => {
    const utf8 = openDocument(file('one'));
    const sjis = openDocument({ ...file('two', false), encoding: 'Shift_JIS' });
    expect(shown.at(-1)).toBe('Shift_JIS');

    switchTab(utf8.id);
    expect(shown.at(-1)).toBe('UTF-8');

    switchTab(sjis.id);
    expect(shown.at(-1)).toBe('Shift_JIS');
  });

  it('replaces an empty tab without a file', () => {
    switchTab(createNewTab('blank.md', '').id);

    openDocument(file('one'));

    expect(tabs.map((tab) => tab.title)).toEqual(['a.md']);
  });
});
