import { describe, it, expect, vi, beforeEach } from 'vitest';

// An English value that is an empty string must clear the text, not keep the text of the previously chosen language.
vi.mock('../../locales/ja.json', () => ({ default: { setup_footer_tail: 'JA_VALUE' } }));
vi.mock('../../locales/en.json', () => ({ default: { setup_footer_tail: '' } }));
vi.mock('../statusManager', () => ({ setLedStatus: () => {}, led: (key: string) => key }));

function stubBrowser(el: { getAttribute: (n: string) => string | null; textContent: string; classList: { contains: () => boolean }; closest: () => null; hasAttribute: () => boolean }) {
  const store = new Map<string, string>([['app_lang', 'en']]);
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, v)
  };
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'en-US' }, configurable: true });
  (globalThis as any).HTMLTextAreaElement = class {};
  (globalThis as any).HTMLInputElement = class {};
  (globalThis as any).document = {
    documentElement: { lang: '' },
    querySelectorAll: () => [el]
  };
  (globalThis as any).window = { dispatchEvent: () => true };
  (globalThis as any).CustomEvent = class {
    constructor(public type: string, public init?: unknown) {}
  };
}

describe('applyI18n with an empty English value', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('clears the text that the Japanese dictionary had put there', async () => {
    const el = {
      getAttribute: (n: string) => (n === 'data-i18n' ? 'setup_footer_tail' : null),
      textContent: 'JA_VALUE',
      classList: { contains: () => false },
      closest: () => null,
      hasAttribute: () => false
    };
    stubBrowser(el);
    const { loadLocales } = await import('../i18n');
    await loadLocales();
    expect(el.textContent).toBe('');
  });
});
