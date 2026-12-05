import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/renderer/core/i18n.js', () => ({ t: (key) => key }));
vi.mock('../src/renderer/ui/notifications/toastManager.js', () => ({ showToast: vi.fn() }));

import { discardDraft, setDraftMode, unstoredTabs, writeDraft } from '../src/renderer/editor/io/draftStore.js';

const tab = { id: 'tab_w', title: 'a.md', model: { getValue: () => 'text' } };
let api;

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => 'encrypted' });
  api = { putDraft: vi.fn(async (draft) => ({ ok: true, id: draft.tabId })), deleteDraft: vi.fn(async () => ({ ok: true })) };
  vi.stubGlobal('window', { engineAPI: api });
});

describe('draft writes', () => {
  it('deletes no draft when switched to memory only', async () => {
    vi.stubGlobal('localStorage', { getItem: () => 'encrypted', setItem: () => {} });
    const kept = { id: 'tab_kept', title: 'k.md', model: { getValue: () => 'k' }, isDirty: true };
    await writeDraft(kept);
    setDraftMode('memory', [kept]);
    expect(api.deleteDraft).not.toHaveBeenCalled();
  });

  it('writes no draft for a tab nothing was typed in when drafts are switched on', async () => {
    vi.stubGlobal('localStorage', { getItem: () => 'encrypted', setItem: () => {} });
    const model = { getValue: () => 'welcome' };
    setDraftMode('encrypted', [
      { id: 'tab_untouched', title: 'a.md', model, filePath: null, isDirty: false },
      { id: 'tab_typed', title: 'b.md', model, filePath: null, isDirty: true }
    ]);
    await vi.waitFor(() => expect(api.putDraft).toHaveBeenCalled());
    expect(api.putDraft.mock.calls.map((call) => call[0].tabId)).toEqual(['tab_typed']);
  });

  it('deletes the stored seq after a failed write, and later seqs keep growing', async () => {
    await writeDraft(tab);
    const first = api.putDraft.mock.calls[0][0].seq;
    api.putDraft.mockResolvedValueOnce({ ok: false });
    await writeDraft(tab);
    discardDraft(tab);
    expect(api.deleteDraft).toHaveBeenCalledWith('tab_w', first);
    await writeDraft(tab);
    expect(api.putDraft.mock.calls[2][0].seq).toBeGreaterThan(api.putDraft.mock.calls[1][0].seq);
  });
});

describe('tabs whose text closing would lose', () => {
  const copy = (id, text) => ({ id, title: `${id}.md`, filePath: null, isDirty: false, isUnsavedCopy: true, model: { getValue: () => text } });

  it('leaves out an empty copy in memory mode', async () => {
    vi.stubGlobal('localStorage', { getItem: () => 'memory' });
    const full = copy('tab_full', 'x');
    expect(await unstoredTabs([copy('tab_empty', ''), full])).toEqual([full]);
  });
});
