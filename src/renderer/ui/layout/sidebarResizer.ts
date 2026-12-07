import { loadLayoutSize, saveLayoutSize } from './layoutMemory.js';
import { SIDEBAR_PANE, clampPaneWidth, isStoredPaneWidthValid } from './paneLimits.js';
import { showChoiceModal } from '../notifications/confirmModal.js';
import { t } from '../../core/i18n.js';

// The width the user chose (module level, so the dictionary widening can read and restore it)
let preferredWidth: number = SIDEBAR_PANE.defaultWidth;
// Set while the sidebar is widened for a dictionary: the width to restore
let widenedFrom: number | null = null;
const WIDEN_POLICY_KEY = 'vect.sidebarWidenPolicy';

function applySidebarWidth(width: number): void {
  document.documentElement.style.setProperty(SIDEBAR_PANE.cssVar, `${width}px`);
  const monaco = (window as any).monacoEditorInstance;
  if (monaco) monaco.layout();
}

function setRestoreButtonVisible(visible: boolean): void {
  const btn = document.getElementById('btnSidebarRestoreWidth');
  if (btn) btn.hidden = !visible;
}

/** Doubles the sidebar width (grows to the left). The editor keeps its minimum, as with a drag. */
function widenSidebar(): void {
  const sidebar = document.getElementById('suggestionSidebar');
  if (!sidebar || widenedFrom !== null) return;
  const current = sidebar.getBoundingClientRect().width;
  widenedFrom = current;
  preferredWidth = clampPaneWidth(SIDEBAR_PANE, current * 2, window.innerWidth);
  applySidebarWidth(preferredWidth);
  setRestoreButtonVisible(true);
}

/** Restores the width from before the dictionary widening */
function restoreSidebar(): void {
  if (widenedFrom === null) return;
  preferredWidth = clampPaneWidth(SIDEBAR_PANE, widenedFrom, window.innerWidth);
  widenedFrom = null;
  applySidebarWidth(preferredWidth);
  saveLayoutSize(SIDEBAR_PANE.storageKey, preferredWidth);
  setRestoreButtonVisible(false);
}

/**
 * Called when a dictionary is loaded. The policy (set by the user at close, default "always") decides:
 * always widen, never widen, or ask first.
 */
export async function widenSidebarForDictionary(): Promise<void> {
  let policy = 'always';
  try {
    policy = localStorage.getItem(WIDEN_POLICY_KEY) || 'always';
  } catch {
    // Storage blocked: use the default
  }
  if (policy === 'never') return;
  if (policy === 'ask') {
    const choice = await showChoiceModal({
      title: t('sidebar_widen_title'),
      message: t('sidebar_widen_message'),
      choices: [{ id: 'widen', text: t('sidebar_widen_action'), primary: true }],
    });
    if (choice !== 'widen') return;
  }
  widenSidebar();
}

/**
 * The close of the widened view: restores the width now and stores what to do next time.
 * Cancel keeps the widened width and changes nothing.
 */
export async function closeWidenedSidebar(): Promise<void> {
  const choice = await showChoiceModal({
    title: t('sidebar_restore_title'),
    message: t('sidebar_restore_message'),
    choices: [
      { id: 'always', text: t('sidebar_restore_always'), primary: true },
      { id: 'never', text: t('sidebar_restore_never') },
      { id: 'ask', text: t('sidebar_restore_ask') },
    ],
  });
  if (choice === null) return;
  try {
    localStorage.setItem(WIDEN_POLICY_KEY, choice);
  } catch {
    // Storage blocked: the choice lasts until the app closes
  }
  restoreSidebar();
}

export function initSidebarResizer(): void {
  const resizer = document.getElementById('sidebarResizer');
  const sidebar = document.getElementById('suggestionSidebar');
  if (!resizer || !sidebar) return;

  // Restore saved width (or the default when none is saved). This runs once at startup, so the startup sweep
  // folds the pane to the rail width and opens it to the target; returning to the top page does not sweep.
  const parsed = loadLayoutSize(SIDEBAR_PANE.storageKey);
  const savedWidth = parsed !== null && isStoredPaneWidthValid(SIDEBAR_PANE, parsed) ? parsed : SIDEBAR_PANE.defaultWidth;
  // The width the user chose. A window resize clamps the applied width to it, so a later, wider window restores it.
  preferredWidth = savedWidth;
  const targetWidth = clampPaneWidth(SIDEBAR_PANE, preferredWidth, window.innerWidth);
  const STARTUP_SWEEP_ENABLED = true;
  if (!STARTUP_SWEEP_ENABLED) {
    document.documentElement.style.setProperty(SIDEBAR_PANE.cssVar, `${targetWidth}px`);
  } else {
  const root = document.documentElement;
  const RAIL_WIDTH = 44;
  sidebar.classList.add('startup-sweep');
  root.style.setProperty(SIDEBAR_PANE.cssVar, `${RAIL_WIDTH}px`);
  // Force a style flush so the rail width is the starting value of the transition; without it the browser
  // sees only the final width and nothing animates
  void sidebar.offsetWidth;
  root.style.setProperty(SIDEBAR_PANE.cssVar, `${targetWidth}px`);
  const endSweep = () => {
    sidebar.classList.remove('startup-sweep');
    if ((window as any).monacoEditorInstance) {
      (window as any).monacoEditorInstance.layout();
    }
  };
  sidebar.addEventListener('transitionend', (e: TransitionEvent) => {
    if (e.propertyName === 'width') endSweep();
  }, { once: true });
  window.setTimeout(endSweep, 1200);
  }

  document.getElementById('btnSidebarRestoreWidth')?.addEventListener('click', () => { void closeWidenedSidebar(); });

  let isDragging = false;
  let startX = 0;
  let startWidth = 0;

  resizer.addEventListener('mousedown', (e: MouseEvent) => {
    e.preventDefault();
    // Dragging the splitter of a folded (rail) sidebar opens it at the chosen width, then the drag continues
    const wasCollapsed = sidebar.classList.contains('collapsed');
    if (wasCollapsed) {
      document.getElementById('btnRailExpand')?.click();
      applySidebarWidth(clampPaneWidth(SIDEBAR_PANE, preferredWidth, window.innerWidth));
    }
    isDragging = true;
    startX = e.clientX;
    // The width transition is still running after an expand, so the start is the chosen width, not the rect
    startWidth = wasCollapsed
      ? clampPaneWidth(SIDEBAR_PANE, preferredWidth, window.innerWidth)
      : sidebar.getBoundingClientRect().width;
    resizer.classList.add('is-dragging');
    document.body.classList.add('resizing-sidebar');

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!isDragging) return;
      const deltaX = startX - moveEvent.clientX;
      const newWidth = clampPaneWidth(SIDEBAR_PANE, startWidth + deltaX, window.innerWidth);
      document.documentElement.style.setProperty(SIDEBAR_PANE.cssVar, `${newWidth}px`);
      if ((window as any).monacoEditorInstance) {
        (window as any).monacoEditorInstance.layout();
      }
    };

    const onMouseUp = () => {
      if (isDragging) {
        isDragging = false;
        resizer.classList.remove('is-dragging');
        document.body.classList.remove('resizing-sidebar');
        const finalWidth = sidebar.getBoundingClientRect().width;
        preferredWidth = finalWidth;
        saveLayoutSize(SIDEBAR_PANE.storageKey, finalWidth);
        if ((window as any).monacoEditorInstance) {
          (window as any).monacoEditorInstance.layout();
        }
      }
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  });

  // Keeps the editor's minimum when the window shrinks (rule 8). Not saved: the chosen width comes back on a wider window.
  window.addEventListener('resize', () => {
    if (isDragging) return;
    const applied = clampPaneWidth(SIDEBAR_PANE, preferredWidth, window.innerWidth);
    document.documentElement.style.setProperty(SIDEBAR_PANE.cssVar, `${applied}px`);
    if ((window as any).monacoEditorInstance) {
      (window as any).monacoEditorInstance.layout();
    }
  });
}
