import { describe, expect, it, vi } from 'vitest';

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
