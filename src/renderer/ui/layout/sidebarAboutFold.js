/**
 * The "How it works and model" row of the right panel: it folds the explanation, the embedding model and the
 * description of the collection. Open the first time, then as the user left it.
 */
import { STORAGE_KEYS } from '../../core/constants.js';
import { readStorage, writeStorage } from '../../core/storage.js';

const section = () => document.getElementById('sidebarAboutFold');

function show(open) {
  const el = section();
  if (!el) return;
  el.classList.toggle('collapsed', !open);
  document.getElementById('btnSidebarAbout')?.setAttribute('aria-expanded', String(open));
}

function remember(open) {
  try {
    writeStorage(STORAGE_KEYS.SIDEBAR_ABOUT, open ? 'open' : 'closed');
  } catch {
    // Storage unavailable: the row still folds, the next start shows it open again
  }
}

export function initSidebarAboutFold() {
  show(readStorage(STORAGE_KEYS.SIDEBAR_ABOUT) !== 'closed');
  document.getElementById('btnSidebarAbout')?.addEventListener('click', () => {
    const open = !!section()?.classList.contains('collapsed');
    show(open);
    remember(open);
  });
}

/** Called while the embedding switch is ON with a model: from here on the panel is in normal use */
export function noteSidebarAboutSeen() {
  // WHY only when nothing is stored, and without folding: the first look stays open until the app closes, the next start is folded
  if (!readStorage(STORAGE_KEYS.SIDEBAR_ABOUT)) remember(false);
}

/** Folds the row to leave the room to the dictionaries (after one was added) */
export function foldSidebarAbout() {
  show(false);
  remember(false);
}

/** Opens the row without storing it: the embedding model has to be chosen in there */
export function openSidebarAboutForModel() {
  show(true);
}
