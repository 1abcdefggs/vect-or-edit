import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/renderer/core/i18n.js', () => ({ t: (key) => key }));
vi.mock('../src/renderer/ui/notifications/toastManager.js', () => ({ showToast: vi.fn() }));

import { migrateDrafts, pendingDraftEntries } from '../src/renderer/editor/io/draftStore.js';

const entry = (content, timestamp) => JSON.stringify({ title: 'a.md', content, filePath: null, timestamp });
let values;
let putDraft;

beforeEach(() => {
  values = new Map();
  vi.stubGlobal('localStorage', {
    get length() { return values.size; },
    key: (i) => [...values.keys()][i] ?? null,
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, String(v)),
    removeItem: (k) => values.delete(k)
  });
  putDraft = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal('window', { engineAPI: { putDraft } });
});

describe('draft migration', () => {
  it('moves drafts from both sources, the newer one first, and leaves settings alone', async () => {
    values.set('autosave_tab_1', entry('browser', 2));
    values.set('editor_auto_save', 'true');
    const moved = await migrateDrafts({ autosave_tab_1: entry('file', 1), autosave_tab_2: entry('only file', 1) });
    expect(moved).toBe(true);
    expect(putDraft.mock.calls.map(([d]) => [d.tabId, d.content])).toEqual([['tab_1', 'browser'], ['tab_2', 'only file']]);
    expect([...values.keys()]).toEqual(['editor_auto_save']);
    expect(pendingDraftEntries()).toEqual({});
  });

  it('never takes the autosave settings, nor a prefixed entry without a document body', async () => {
    const settings = ['editor_auto_save', 'editor_auto_save_idle', 'editor_auto_save_newline', 'editor_auto_save_delay_ms'];
    settings.forEach((key) => values.set(key, JSON.stringify({ content: 'not a draft' })));
    values.set('autosave_delay', '1500');
    values.set('autosave_other', JSON.stringify({ title: 'no body' }));
    expect(await migrateDrafts(Object.fromEntries(values))).toBe(false);
    expect(putDraft).not.toHaveBeenCalled();
    expect(values.size).toBe(settings.length + 2);
  });

  it('keeps a draft that could not be stored', async () => {
    putDraft.mockResolvedValue({ ok: false });
    values.set('autosave_tab_3', entry('kept', 1));
    expect(await migrateDrafts()).toBe(false);
    expect(values.has('autosave_tab_3')).toBe(true);
    expect(Object.keys(pendingDraftEntries())).toEqual(['autosave_tab_3']);
  });
});
