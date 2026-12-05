import { beforeEach, describe, expect, it, vi } from 'vitest';

const asked = [];
vi.mock('../src/renderer/core/i18n.js', () => ({ t: (key) => key }));
vi.mock('../src/renderer/ui/notifications/toastManager.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/renderer/ui/notifications/confirmModal.js', () => ({
  showChoiceModal: vi.fn(() => new Promise((resolve) => asked.push(resolve)))
}));

import { writeDraft } from '../src/renderer/editor/io/draftStore.js';
import { releasePath } from '../src/renderer/editor/io/openDocuments.js';

describe('taking a path from another tab', () => {
  let calls;
  beforeEach(() => {
    calls = [];
    vi.stubGlobal('localStorage', { getItem: () => 'encrypted' });
    vi.stubGlobal('window', {
      engineAPI: {
        putDraft: vi.fn(async (draft) => {
          calls.push('put');
          return { ok: true, id: draft.filePath ? 'doc_x' : draft.tabId };
        }),
        deleteDraft: vi.fn(async (id) => {
          calls.push(`delete ${id}`);
          return { ok: true };
        })
      }
    });
  });

  it('stores the new draft before the former one is deleted', async () => {
    const tab = { id: 'tab_r', title: 'a.md', filePath: 'C:/a.md', model: { getValue: () => 'text' } };
    await writeDraft(tab);
    calls = [];
    await releasePath([tab]);
    expect(calls).toEqual(['put', 'delete doc_x']);
  });
});
