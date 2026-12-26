import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.mock('../../../core/storage.js', () => ({
  readStorage: (key: string) => store.get(key) ?? null,
  writeStorage: (key: string, value: string) => { store.set(key, value); }
}));
import { foldSidebarAbout, initSidebarAboutFold, noteSidebarAboutSeen, openSidebarAboutForModel } from '../sidebarAboutFold.js';

const KEY = 'vect_sidebar_about';
let collapsed: boolean;
let expanded: string;
let press: () => void;

/** A fresh window: the row as the page draws it */
function start() {
  collapsed = false;
  expanded = 'true';
  const section = { classList: { contains: () => collapsed, toggle: (_: string, on: boolean) => { collapsed = on; } } };
  const button = {
    setAttribute: (_: string, value: string) => { expanded = value; },
    addEventListener: (_: string, fn: () => void) => { press = fn; }
  };
  vi.stubGlobal('document', { getElementById: (id: string) => (id === 'sidebarAboutFold' ? section : button) });
  initSidebarAboutFold();
}

describe('the "How it works and model" row', () => {
  beforeEach(() => store.clear());

  it('is open the first time, stays open that time, and is folded at the next start', () => {
    start();
    noteSidebarAboutSeen();
    expect([collapsed, expanded]).toEqual([false, 'true']);
    start();
    expect([collapsed, expanded]).toEqual([true, 'false']);
  });

  it('stays open at each start until the embedding was used once', () => {
    start();
    start();
    expect(collapsed).toBe(false);
  });

  it('remembers what the user chose', () => {
    start();
    noteSidebarAboutSeen();
    press();
    expect(collapsed).toBe(true);
    press();
    noteSidebarAboutSeen();
    start();
    expect([collapsed, expanded]).toEqual([false, 'true']);
  });

  it('folds after a dictionary was added, and opens for the model choice without storing it', () => {
    start();
    foldSidebarAbout();
    expect(collapsed).toBe(true);
    openSidebarAboutForModel();
    expect([collapsed, store.get(KEY)]).toEqual([false, 'closed']);
  });
});
