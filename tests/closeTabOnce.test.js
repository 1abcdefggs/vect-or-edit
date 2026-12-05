import { afterEach, describe, expect, it, vi } from 'vitest';

const answers = [];
vi.mock('../src/renderer/core/i18n.js', () => ({ t: (key) => key }));
vi.mock('../src/renderer/editor/core/editorCore.js', () => ({
  getEditorInstance: () => ({ setModel: () => {}, focus: () => {} }),
  getMonaco: () => ({ editor: { createModel: (text) => ({ getValue: () => text, onDidChangeContent: () => {}, dispose: () => {} }) } })
}));
vi.mock('../src/renderer/editor/ui/autoSaveManager.js', () => ({ triggerAdaptiveAutoSave: vi.fn() }));
vi.mock('../src/renderer/editor/io/draftStore.js', () => ({
  scheduleDraft: vi.fn(), discardDraft: vi.fn(), renewDraft: vi.fn(), writeDraft: vi.fn()
}));
vi.mock('../src/renderer/ui/notifications/toastManager.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/renderer/ui/notifications/closeGuard.js', () => ({ confirmClose: vi.fn(async () => true) }));
vi.mock('../src/renderer/ui/notifications/confirmModal.js', () => ({
  showChoiceModal: vi.fn(() => new Promise((resolve) => answers.push(resolve)))
}));

import { closeTab, createNewTab, tabs } from '../src/renderer/editor/tabs/tabState.js';
import { queueWrite } from '../src/renderer/editor/io/writeQueue.js';
import { showToast } from '../src/renderer/ui/notifications/toastManager.js';

describe('closing a tab', () => {
  it('asks about an unnamed copy nothing was typed in', async () => {
    const copy = createNewTab('copy.md', 'text');
    copy.isUnsavedCopy = true;
    const closed = closeTab(copy.id);
    await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0));
    answers.pop()(null);
    await closed;
    expect(tabs).toContain(copy);
    tabs.splice(tabs.indexOf(copy), 1);
  });

  it('asks once for two requests and removes only that tab', async () => {
    const first = createNewTab('a.md', 'a');
    createNewTab('b.md', 'b');
    first.isDirty = true;
    const both = [closeTab(first.id), closeTab(first.id)];
    await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0));
    expect(answers).toHaveLength(1);
    answers[0]('discard');
    await Promise.all(both);
    expect(tabs.map((tab) => tab.title)).toEqual(['b.md']);
  });
});

describe('save and close', () => {
  afterEach(() => vi.unstubAllGlobals());

  const dirtyTab = (title, extra) => Object.assign(createNewTab(title, 'text'), { isDirty: true, ...extra });
  const chooseSave = async (tab, saveFile) => {
    vi.stubGlobal('window', { engineAPI: { saveFile } });
    answers.length = 0;
    const closed = closeTab(tab.id);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers[0]('save');
    return closed;
  };
  const written = () => vi.fn(async () => ({ success: true, filePath: 'C:\\docs\\a.md' }));

  it('writes a document with a file without forcing the dialog', async () => {
    const tab = dirtyTab('a.md', { filePath: 'C:\\docs\\a.md' });
    const saveFile = written();
    await chooseSave(tab, saveFile);
    expect(saveFile.mock.calls[0].slice(0, 3)).toEqual(['text', 'C:\\docs\\a.md', false]);
    expect(tabs).not.toContain(tab);
  });

  it('forces the dialog for an unnamed document', async () => {
    const tab = dirtyTab('new.md');
    const saveFile = written();
    await chooseSave(tab, saveFile);
    expect(saveFile.mock.calls[0][2]).toBe(true);
  });

  it.each([
    [{ success: false, canceled: true }, 0],
    [{ success: false, error: 'disk full' }, 1]
  ])('keeps the tab when the save ends with %o', async (result, toasts) => {
    showToast.mockClear();
    const tab = dirtyTab('b.md');
    await chooseSave(tab, vi.fn(async () => result));
    expect(tabs).toContain(tab);
    expect(showToast).toHaveBeenCalledTimes(toasts);
  });

  it('keeps the tab when text changed during the write', async () => {
    const tab = dirtyTab('c.md', { filePath: 'C:\\docs\\c.md' });
    let text = 'text';
    tab.model.getValue = () => text;
    await chooseSave(tab, vi.fn(async () => {
      text = 'typed later';
      return { success: true, filePath: tab.filePath };
    }));
    expect(tabs).toContain(tab);
  });

  it('waits for the write already under way', async () => {
    const tab = dirtyTab('d.md', { filePath: 'C:\\docs\\d.md' });
    let finish;
    queueWrite(tab.id, () => new Promise((resolve) => { finish = resolve; }));
    const saveFile = written();
    const closed = chooseSave(tab, saveFile);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(saveFile).not.toHaveBeenCalled();
    finish();
    await closed;
    expect(saveFile).toHaveBeenCalledOnce();
  });
});
