import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import ja from '../../../locales/ja.json';
import en from '../../../locales/en.json';

// The eye button's icon and tooltip must be written again when the language changes
const state = vi.hoisted(() => ({ lang: 'ja', visible: true }));

vi.mock('../../../core/i18n', () => ({
  t: (key: string) => ((state.lang === 'ja' ? ja : en) as Record<string, string>)[key] ?? key
}));
vi.mock('../../../core/tipFormat', () => ({ formatTipText: (_key: string, text: string) => text }));
vi.mock('../../../core/settingsRegistry', () => ({ SETTINGS_REGISTRY: [] }));
vi.mock('../../../core/settingsStore', () => ({
  settingsStore: { isVisible: () => state.visible, onVisibilityChange: () => () => {} }
}));
vi.mock('../../notifications/toastManager.js', () => ({ showToast: () => {} }));

// Minimal element stand-in: attributes, classes, text, title and child lookup
function fakeEl(kids: Record<string, unknown> = {}) {
  const attrs = new Map<string, string>();
  const classes = new Set<string>();
  return {
    attrs,
    classes,
    textContent: '',
    title: '',
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    getAttribute: (k: string) => attrs.get(k) ?? null,
    classList: {
      toggle: (name: string, force?: boolean) => {
        const on = force ?? !classes.has(name);
        if (on) classes.add(name);
        else classes.delete(name);
        return on;
      }
    },
    querySelector: (sel: string) => (kids[sel] ?? null)
  };
}

describe('Shown/Hidden eye button follows the language', () => {
  const handlers: Array<() => void> = [];
  const toggle = fakeEl({ '.material-symbols-outlined': fakeEl() });
  toggle.setAttribute('data-ui-key', 'pinnedThing');

  beforeAll(async () => {
    vi.stubGlobal('window', {
      addEventListener: (type: string, fn: () => void) => {
        if (type === 'app:languageChanged') handlers.push(fn);
      },
      dispatchEvent: () => true
    });
    vi.stubGlobal('document', {
      querySelectorAll: (sel: string) => (sel === '.vis-toggle[data-ui-key]' ? [toggle] : [])
    });
    await import('../settingsModalRenderer');
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('writes the English tooltip for the click action and marks the current state', () => {
    state.lang = 'en';
    state.visible = true;
    handlers.forEach((fn) => fn());

    expect(toggle.title).toBe('Hidden');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });

  it('writes the Japanese tooltip back when the part is hidden', () => {
    state.lang = 'ja';
    state.visible = false;
    handlers.forEach((fn) => fn());

    expect(toggle.title).toBe(ja.vis_state_shown);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
  });
});
