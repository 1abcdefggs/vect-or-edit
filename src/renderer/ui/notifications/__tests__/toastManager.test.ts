import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../logToastStrip.js', () => ({ showLogToastStrip: () => false }));
vi.mock('../closeGuard.js', () => ({ confirmClose: vi.fn(async () => true) }));
vi.mock('../../../core/i18n.js', () => ({ t: (key: string) => key }));

const { showToast } = await import('../toastManager.js');

/** Only what showToast touches; the tests run without a DOM library */
class FakeEl {
  id = ''; className = ''; type = ''; textContent = ''; innerHTML = '';
  style = { cssText: '' }; dataset: Record<string, string> = {};
  children: FakeEl[] = []; listeners: Record<string, (e: unknown) => unknown> = {};
  classList = { add: () => {} };
  append(...nodes: FakeEl[]) { this.children.push(...nodes); }
  appendChild(node: FakeEl) { this.children.push(node); }
  addEventListener(name: string, fn: (e: unknown) => unknown) { this.listeners[name] = fn; }
  querySelector(selector: string) { return this.children.find((c) => `.${c.className}` === selector) ?? null; }
  remove() {}
}

describe('showToast', () => {
  let body: FakeEl;
  const part = (name: string) => body.children[0].children.find((c) => c.className.split(' ')[0] === name)!;

  beforeEach(() => {
    vi.useFakeTimers();
    body = new FakeEl();
    vi.stubGlobal('document', { body, getElementById: () => null, createElement: () => new FakeEl() });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('closes through a button labelled "Close"', async () => {
    showToast('saved', 'success');
    const button = part('toast-close-btn');
    expect(button.textContent).toBe('tip_close');
    expect(button.innerHTML).toBe('');
    const remove = vi.spyOn(body.children[0], 'remove');
    await button.listeners.click({ stopPropagation: () => {} });
    vi.advanceTimersByTime(250);
    expect(remove).toHaveBeenCalled();
  });

  it('shows the turning icon only for work in progress', () => {
    showToast('installing', 'info', null, { inProgress: true });
    expect(part('toast-icon').className).toBe('toast-icon is-in-progress');
    body.children = [];
    showToast('done', 'info');
    expect(part('toast-icon').className).toBe('toast-icon');
  });
});
