import { describe, it, expect, vi } from 'vitest';

// WHY mocked: these modules reach Monaco and the DOM; only the list handling is tested
vi.mock('../vectorSearch.js', () => ({ resendLastSearch: () => {} }));
vi.mock('../../editor/editorManager.js', () => ({ refreshLinter: () => {} }));
vi.mock('../../core/icons.js', () => ({ icons: {} }));
vi.mock('../../core/i18n.js', () => ({ i18n: {}, t: (key: string) => key }));
vi.mock('../../ui/notifications/closeGuard.js', () => ({ confirmClose: () => {} }));
vi.mock('../searchUi.js', () => ({ setLoadedSlotCount: () => {} }));
vi.mock('../embeddingModels.js', () => ({ getActiveModelId: () => '', getEmbeddingModel: () => null }));
vi.mock('../slotFilters.js', () => ({ getSlotFilter: () => null, setSlotFilter: () => {} }));
vi.mock('../dictionaryWeights.js', () => ({ WEIGHT_DEFAULT: 1, WEIGHT_MAX: 10, WEIGHT_MIN: 0.1, getDictionaryWeight: () => 1, hasDictionaryWeight: () => false, setDictionaryWeight: () => {}, setWeightSlots: () => {} }));
vi.mock('../../ui/layout/sidebarResizer.js', () => ({ widenSidebarForDictionary: async () => {} }));
vi.mock('../../ui/notifications/toastManager.js', () => ({ showToast: () => {} }));
vi.mock('../../ui/settings/settingsLocks.js', () => ({ setSettingRowLocked: () => {}, setDictionaryCount: () => {} }));

import { addKnowledgeSlot, loadSlotDomain } from '../dictionary.js';

describe('addKnowledgeSlot', () => {
  it('names every refused file in one message', async () => {
    const alert = vi.fn();
    const refused = [{ errorCode: 'error_v4_marker', errorParams: {} }, { errorCode: 'error_slot_empty', errorParams: {} }];
    vi.stubGlobal('alert', alert);
    vi.stubGlobal('window', { engineAPI: { addKnowledgeSlot: async () => ({ success: false, ...refused[0], refused }) } });
    try {
      expect(await addKnowledgeSlot(undefined, undefined)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(alert.mock.calls).toEqual([['error_v4_marker\n\nerror_slot_empty']]);
  });

  it('shows the refused list once when the add is canceled', async () => {
    const alert = vi.fn();
    const refused = [{ errorCode: 'error_v4_marker', errorParams: {} }];
    vi.stubGlobal('alert', alert);
    vi.stubGlobal('window', { engineAPI: { addKnowledgeSlot: async () => ({ success: false, canceled: true, refused }) } });
    try {
      expect(await addKnowledgeSlot(undefined, undefined)).toEqual({ success: false, canceled: true, refused });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(alert.mock.calls).toEqual([['error_v4_marker']]);
  });

  it('shows the refused list before the password prompt', async () => {
    // WHY fake document: the prompt is DOM-only and never answered here; the test ends at the prompt
    const alert = vi.fn();
    const order: string[] = [];
    const refused = [{ errorCode: 'error_v4_marker', errorParams: {} }];
    const element = new Proxy({ style: {} } as Record<string | symbol, unknown>, {
      get: (target, key) => (key in target ? target[key] : () => {}),
      set: (target, key, value) => { target[key] = value; return true; },
    });
    vi.stubGlobal('alert', (msg: string) => { order.push(`alert:${msg}`); alert(msg); });
    vi.stubGlobal('document', { createElement: () => { order.push('prompt'); return element; }, body: element });
    vi.stubGlobal('window', { engineAPI: { addKnowledgeSlot: async () => ({ success: false, requiresPassword: true, filePath: 'C:/x/a.venc', locked: [{ filePath: 'C:/x/a.venc', importMode: null }], refused }) } });
    try {
      void addKnowledgeSlot(undefined, undefined);
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      vi.unstubAllGlobals();
    }
    // WHY first two only: the prompt builds several elements; the order is what matters
    expect(order[0]).toBe('alert:error_v4_marker');
    expect(order[1]).toBe('prompt');
    expect(order.filter((entry) => entry.startsWith('alert'))).toHaveLength(1);
  });
});

describe('addKnowledgeSlot with encrypted files', () => {
  /** Runs one add with the given replies; `answers` are the passwords typed, null is Cancel */
  async function run(replies: any[], answers: (string | null)[]) {
    const calls: unknown[][] = [];
    const events: string[] = [];
    // WHY fake document: the prompt is DOM-only; each prompt is answered through its own buttons
    const makeElement = () => ({ style: {}, classList: { contains: () => true }, appendChild: () => {}, removeChild: () => {}, focus: () => {} }) as any;
    let created: any[] = [];
    const body = makeElement();
    body.appendChild = () => {
      // WHY emptied here: the next prompt must be answered through its own elements
      const elements = created;
      created = [];
      events.push('prompt');
      setTimeout(() => {
        const answer = answers.shift();
        const button = elements.find((el) => el.textContent === (answer === null ? 'common_cancel' : 'btn_unlock'));
        elements.find((el) => el.type === 'password').value = answer;
        button.onclick();
      }, 0);
    };
    vi.stubGlobal('document', {
      createElement: () => { const el = makeElement(); created.push(el); return el; },
      getElementById: () => null,
      querySelectorAll: () => [],
      body,
    });
    vi.stubGlobal('alert', (msg: string) => events.push(`alert:${msg}`));
    vi.stubGlobal('window', {
      engineAPI: {
        addKnowledgeSlot: async (...args: unknown[]) => { calls.push(args); events.push('call'); return replies.shift(); },
      },
    });
    try {
      const result = await addKnowledgeSlot(undefined, undefined);
      return { result, calls, events };
    } finally {
      vi.unstubAllGlobals();
    }
  }
  const lockedOnly = (mode: string | null, ...files: string[]) => ({
    success: false, requiresPassword: true, filePath: files[0], importMode: mode, locked: files.map((filePath) => ({ filePath, importMode: mode })), refused: [],
  });

  it('adds the other files and asks once for the encrypted one', async () => {
    const first = { ...lockedOnly('copy', 'C:/x/b.venc'), success: true, slots: [] };
    const second = { success: true, slots: [], importMode: 'copy', totalCount: 3 };
    const { result, calls, events } = await run([first, second], ['pw']);
    expect(calls).toEqual([[undefined, undefined, undefined], ['C:/x/b.venc', 'pw', 'copy']]);
    expect(events).toEqual(['call', 'prompt', 'call']);
    expect(result).toBe(second);
  });

  it('asks for the second file after a cancel on the first', async () => {
    const second = { success: true, slots: [], importMode: 'reference' };
    const { result, calls, events } = await run([lockedOnly(null, 'C:/x/a.venc', 'C:/x/b.venc'), second], [null, 'pw']);
    expect(calls[1]).toEqual(['C:/x/b.venc', 'pw', undefined]);
    expect(events).toEqual(['call', 'prompt', 'prompt', 'call']);
    expect(result).toBe(second);
  });

  it('passes the import mode chosen for the first file to the next one', async () => {
    const added = { success: true, slots: [], importMode: 'reference' };
    const { calls } = await run([lockedOnly(null, 'C:/x/a.venc', 'C:/x/b.venc'), added, added], ['pw', 'pw']);
    expect(calls[2]).toEqual(['C:/x/b.venc', 'pw', 'reference']);
  });

  it('stops asking when "copy or link" is canceled', async () => {
    const canceled = { success: false, canceled: true, refused: [] };
    const { result, events } = await run([lockedOnly(null, 'C:/x/a.venc', 'C:/x/b.venc'), canceled], ['pw']);
    expect(events).toEqual(['call', 'prompt', 'call']);
    expect(result).toBe(canceled);
  });

  it('returns nothing when the prompt of the only file is canceled', async () => {
    const { result, calls } = await run([lockedOnly(null, 'C:/x/a.venc')], [null]);
    expect(calls).toHaveLength(1);
    expect(result).toBeNull();
  });

  it('shows the refusal, then asks', async () => {
    const reply = { ...lockedOnly(null, 'C:/x/a.venc'), refused: [{ errorCode: 'error_v4_marker', errorParams: {} }] };
    const { events } = await run([reply], [null]);
    expect(events).toEqual(['call', 'alert:error_v4_marker', 'prompt']);
  });
});

describe('loadSlotDomain', () => {
  it('announces a domain name that arrived, and nothing for a dictionary without one', async () => {
    const dispatched: string[] = [];
    vi.stubGlobal('window', {
      dispatchEvent: (e: Event) => dispatched.push(e.type),
      engineAPI: { getSlotInfo: async (id: string) => ({ success: true, header: id === 'named' ? { domain: 'medicine' } : {} }) },
    });
    try {
      await loadSlotDomain({ id: 'plain' });
      expect(dispatched).toEqual([]);
      await loadSlotDomain({ id: 'named' });
      expect(dispatched).toEqual(['app:dictionaryNamesChanged']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
