import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/renderer/core/i18n.js', () => ({ t: (key) => key }));
vi.mock('../src/renderer/ui/notifications/toastManager.js', () => ({ showToast: vi.fn() }));

import { writeDraft } from '../src/renderer/editor/io/draftStore.js';
import { holdWritesOf, queueWrite } from '../src/renderer/editor/io/writeQueue.js';

describe('writes that cross each other', () => {
  it('keeps the later draft when the earlier one answers last', async () => {
    const replies = [];
    const deleted = [];
    vi.stubGlobal('localStorage', { getItem: () => 'encrypted' });
    vi.stubGlobal('window', {
      engineAPI: {
        putDraft: () => new Promise((resolve) => replies.push(resolve)),
        deleteDraft: vi.fn(async (id) => {
          deleted.push(id);
          return { ok: true };
        })
      }
    });
    const tab = { id: 'tab_o', title: 'a.md', filePath: 'C:/a.md', model: { getValue: () => 'text' } };
    const early = writeDraft(tab);
    await vi.waitFor(() => expect(replies).toHaveLength(1));
    const late = writeDraft(tab);
    await vi.waitFor(() => expect(replies).toHaveLength(2));
    replies[1]({ ok: true, id: 'new' });
    await late;
    replies[0]({ ok: true, id: 'old' });
    await early;
    expect(deleted).toEqual(['old']);
  });

  it('waits for the running write of a held tab and holds later ones', async () => {
    const order = [];
    let finish;
    queueWrite('t1', () => new Promise((resolve) => { finish = resolve; }).then(() => order.push('running')));
    const held = holdWritesOf([{ id: 't1' }]).then((release) => {
      order.push('held');
      return release;
    });
    const later = queueWrite('t1', async () => order.push('later'));
    await vi.waitFor(() => expect(finish).toBeDefined());
    finish();
    const release = await held;
    order.push('taken');
    release();
    await later;
    expect(order).toEqual(['running', 'held', 'taken', 'later']);
  });
});
