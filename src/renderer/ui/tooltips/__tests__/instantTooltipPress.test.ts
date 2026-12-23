import { beforeEach, describe, expect, it, vi } from 'vitest';

// The box after a mouse press or a removed control (node environment: a minimal DOM stub)
vi.mock('../tooltipGap.js', () => ({ getTooltipGapRatio: () => 0 }));
vi.mock('../tooltipEnabled.js', () => ({ isTooltipEnabled: () => true }));

class Stub {
  parentElement: Stub | null = null;
  isConnected = true;
  dataset: Record<string, string> = {};
  style: Record<string, string> & { setProperty: () => void } = { setProperty: () => {} } as never;
  textContent = '';
  offsetWidth = 10;
  offsetHeight = 10;
  private attrs = new Map<string, string>();
  constructor(title?: string) { if (title) this.attrs.set('title', title); }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  removeAttribute(name: string) { this.attrs.delete(name); }
  hasAttribute(name: string) { return this.attrs.has(name); }
  // The lookup only asks for the tooltip sources; menu panels and the sidebar are not there
  closest(selector: string) { return selector.includes('[title]') && this.hasAttribute('title') ? this : null; }
  contains(node: unknown) { return node === this; }
  querySelector() { return null; }
  getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }; }
  appendChild() {}
}

let listeners: Record<string, (e: unknown) => void>;
let mutated: () => void;
let box: Stub;

const move = (target: Stub) => listeners.mousemove({ target, clientX: 1, clientY: 1 });

beforeEach(async () => {
  listeners = {};
  box = new Stub();
  const add = (type: string, fn: (e: unknown) => void) => { listeners[type] = fn; };
  vi.stubGlobal('Element', Stub);
  vi.stubGlobal('document', { addEventListener: add, createElement: () => box, body: new Stub(), documentElement: { addEventListener: () => {} }, elementFromPoint: () => null });
  vi.stubGlobal('window', { addEventListener: () => {}, innerWidth: 1200, innerHeight: 800 });
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: () => void) { mutated = callback; }
    observe() {}
  });
  vi.resetModules();
  (await import('../instantTooltip')).initInstantTooltips();
});

describe('instant tooltip', () => {
  it('hides on a mouse press and stays hidden over the same control', () => {
    const button = new Stub('Do it');
    move(button);
    expect(box.style.display).toBe('block');
    listeners.mousedown({});
    expect(box.style.display).toBe('none');
    move(button);
    expect(box.style.display).toBe('none');
    // Neither tooltip returns while the pointer stays, and the title comes back on leave
    expect(button.getAttribute('title')).toBeNull();
    move(new Stub());
    expect(button.getAttribute('title')).toBe('Do it');
    move(button);
    expect(box.style.display).toBe('block');
  });

  it('keeps a title set by the click, without showing it again', () => {
    const button = new Stub('Before');
    move(button);
    listeners.mousedown({});
    button.setAttribute('title', 'After');
    move(button);
    expect(button.getAttribute('title')).toBeNull();
    move(new Stub());
    expect(button.getAttribute('title')).toBe('After');
  });

  it('hides when its control is removed, and restores the title', () => {
    const button = new Stub('Do it');
    move(button);
    mutated();
    expect(box.style.display).toBe('block');
    button.isConnected = false;
    mutated();
    expect(box.style.display).toBe('none');
    expect(button.getAttribute('title')).toBe('Do it');
  });
});
