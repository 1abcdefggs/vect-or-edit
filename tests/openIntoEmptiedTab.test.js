import { beforeEach, describe, expect, it, vi } from 'vitest';

const writes = vi.hoisted(() => []);

function fakeModel(initial) {
  let value = initial;
  let listener = () => {};
  return {
    getValue: () => value,
    setValue: (v) => { value = v; listener({ changes: [{ text: v }] }); },
    onDidChangeContent: (fn) => { listener = fn; },
    getLanguageId: () => 'markdown'
  };
}

vi.mock('../src/renderer/editor/core/editorCore.js', () => ({
  getMonaco: () => ({ editor: { createModel: fakeModel } }),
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
vi.mock('../src/renderer/editor/ui/statusBarManager.js', () => ({ updateStatusBar: vi.fn(), markSavedAsUtf8: vi.fn() }));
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
const { createNewTab, switchTab, tabs } = await import('../src/renderer/editor/tabs/tabState.js');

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
});
