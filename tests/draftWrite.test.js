import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/renderer/core/i18n.js', () => ({ t: (key) => key }));
vi.mock('../src/renderer/ui/notifications/toastManager.js', () => ({ showToast: vi.fn() }));

import { discardDraft, writeDraft } from '../src/renderer/editor/io/draftStore.js';

const tab = { id: 'tab_w', title: 'a.md', model: { getValue: () => 'text' } };
let api;

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => 'encrypted' });
  api = { putDraft: vi.fn(async () => ({ ok: true })), deleteDraft: vi.fn(async () => ({ ok: true })) };
  vi.stubGlobal('window', { engineAPI: api });
});

describe('draft writes', () => {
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
