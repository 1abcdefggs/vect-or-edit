/**
 * Instant tooltip that follows the pointer.
 * It appears with no delay, above the control it describes (so it does not cover the choices below it),
 * and goes below only when there is no room above.
 * Sources: `data-instant-tooltip="text"`, or a plain `title` attribute. A `title` is moved into the instant
 * tooltip while hovered, so the slow native tooltip never shows; it is restored on leave.
 */

import { getTooltipGapRatio } from './tooltipGap.js';
import { isTooltipEnabled } from './tooltipEnabled.js';

const EDGE_MARGIN = 4;
// Gap between a menu panel and a tooltip placed beside it
const MENU_GAP = 8;
// Clearance beyond the cursor image. Windows' pointer size (CursorBaseSize, default 32) is read from main.
const CURSOR_EXTRA_MARGIN = 0;
// The gap is a share of the pointer size, chosen in settings (ui/tooltips/tooltipGap.js).
const DEFAULT_CURSOR_SIZE = 32;
const TOOLTIP_SOURCE = '[data-instant-tooltip], [title]';

let cursorSize = DEFAULT_CURSOR_SIZE;
let tip: HTMLDivElement | null = null;
let activeTarget: HTMLElement | null = null;
let activeText = '';
// Set by a mouse press: no box again until the pointer reaches another target
let muted = false;
let restoreTitle: (() => void) | null = null;
let pointer: { x: number; y: number } | null = null;
let placeFrame = 0;

function ensureTip(): HTMLDivElement {
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'instant-tooltip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
  }
  return tip;
}

/** Puts a moved `title` back on the element it came from. */
function releaseTitle(): void {
  if (restoreTitle) {
    restoreTitle();
    restoreTitle = null;
  }
}

/**
 * Returns the text to show for an element, moving its `title` out of the way so the native tooltip stays hidden.
 * Titles on ancestors are moved too: the browser falls back to the nearest ancestor title once the element's own
 * is removed, which would show a second (native) tooltip next to ours.
 */
function adoptTitle(el: HTMLElement): string {
  const ownTitle = el.getAttribute('title');
  const moved: Array<[HTMLElement, string]> = [];
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const value = node.getAttribute('title');
    if (value !== null) {
      node.removeAttribute('title');
      moved.push([node, value]);
    }
  }
  if (moved.length > 0) {
    // A title that was set again meanwhile (a language change redraws the texts) is newer than the moved one: keep it
    restoreTitle = () => moved.forEach(([node, value]) => {
      if (!node.hasAttribute('title')) node.setAttribute('title', value);
    });
  }
  return el.dataset.instantTooltip || ownTitle || '';
}

/**
 * What to do with a tooltip over a menu:
 * - 'show': the usual place, above the control
 * - 'beside': a menu item with a description; the box goes beside the menu, so it never covers the items
 * - 'suppress': no box. The title of a menu bar item that is open repeats its items, and a menu item whose
 *   description equals its label adds nothing.
 */
export type TipRule = 'show' | 'beside' | 'suppress';

const MENU_PANEL = '.menu-dropdown, .save-dropdown-menu';

/**
 * The menu panel the target belongs to. When the target lookup misses it, the pointer's position decides,
 * so a box over an open panel is never placed above the control (over the panel's own items).
 */
function menuPanelOf(target: HTMLElement | null, x?: number, y?: number): HTMLElement | null {
  const direct = target?.closest<HTMLElement>(MENU_PANEL) ?? null;
  if (direct || x === undefined || y === undefined) return direct;
  return document.elementFromPoint(x, y)?.closest<HTMLElement>(MENU_PANEL) ?? null;
}

export function tipRule(target: HTMLElement, text: string, point?: { x: number; y: number }): TipRule {
  const panel = menuPanelOf(target, point?.x, point?.y);
  if (!panel) {
    return target.closest('.menu-bar-item.open') ? 'suppress' : 'show';
  }
  const label = target.querySelector<HTMLElement>('.menu-item-label')?.textContent?.trim() ?? '';
  return label !== '' && label === text.trim() ? 'suppress' : 'beside';
}

function hide(): void {
  releaseTitle();
  activeTarget = null;
  activeText = '';
  muted = false;
  if (tip) tip.style.display = 'none';
}

/**
 * Lowest allowed top for a box spanning [left, left + w]. The native minimize / maximize / close buttons are drawn
 * above the page (titleBarOverlay), so no z-index can lift a tooltip over them.
 */
function minTopFor(left: number, w: number): number {
  const overlay = (navigator as Navigator & {
    windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect(): DOMRect };
  }).windowControlsOverlay;
  if (!overlay?.visible) return EDGE_MARGIN;
  const free = overlay.getTitlebarAreaRect();
  const underButtons = left < free.left || left + w > free.right;
  return underButtons ? free.bottom + EDGE_MARGIN : EDGE_MARGIN;
}

function place(x: number, y: number): void {
  const el = ensureTip();
  const { offsetWidth: w, offsetHeight: h } = el;

  // Default: above the control it describes, so the text never covers the choices that follow it
  // (a dropdown list, a row of buttons). Near the right edge the box slides left at its full width
  // (it does not shrink and re-wrap). It goes below the control only when there is no room above.
  const cursorClearance = Math.round(cursorSize * getTooltipGapRatio()) + CURSOR_EXTRA_MARGIN;
  const box = activeTarget?.getBoundingClientRect();
  // Menu item with a description: beside the menu panel (to its right), level with the item
  const panel = menuPanelOf(activeTarget, pointer?.x, pointer?.y)?.getBoundingClientRect();
  if (panel && box && panel.right + MENU_GAP + w <= window.innerWidth - EDGE_MARGIN) {
    const beside = panel.right + MENU_GAP;
    const besideTop = Math.min(Math.max(box.top + box.height / 2 - h / 2, EDGE_MARGIN), window.innerHeight - EDGE_MARGIN - h);
    el.style.left = `${beside}px`;
    el.style.top = `${besideTop}px`;
    el.dataset.side = 'right';
    el.style.setProperty('--tail-y', `${Math.min(Math.max(box.top + box.height / 2 - besideTop, 12), h - 12)}px`);
    return;
  }
  // Right sidebar: the box goes to the left of the sidebar, over the editor, so it never covers the sidebar's own content
  const sidebar = activeTarget?.closest('#suggestionSidebar')?.getBoundingClientRect();
  if (sidebar && box && sidebar.left - cursorClearance - w >= EDGE_MARGIN) {
    const sideLeft = sidebar.left - cursorClearance - w;
    const sideTop = Math.min(Math.max(box.top + box.height / 2 - h / 2, minTopFor(sideLeft, w)), window.innerHeight - EDGE_MARGIN - h);
    el.style.left = `${sideLeft}px`;
    el.style.top = `${sideTop}px`;
    el.dataset.side = 'left';
    el.style.setProperty('--tail-y', `${Math.min(Math.max(box.top + box.height / 2 - sideTop, 12), h - 12)}px`);
    return;
  }
  let left = x + cursorClearance;
  if (left + w > window.innerWidth - EDGE_MARGIN) left = window.innerWidth - EDGE_MARGIN - w;
  let top = (box ? box.top : y) - cursorClearance - h;
  const minTop = minTopFor(Math.max(EDGE_MARGIN, left), w);
  const above = top >= minTop;
  if (!above) top = (box ? box.bottom : y) + cursorClearance;
  // Placed below near the window bottom, the box must not leave the window
  top = Math.min(top, window.innerHeight - EDGE_MARGIN - h);

  el.style.left = `${Math.max(EDGE_MARGIN, left)}px`;
  el.style.top = `${Math.max(minTop, top)}px`;
  // Speech bubble: the tail points at the pointer, from the top edge (below) or the bottom edge (above)
  el.dataset.side = above ? 'above' : 'below';
  const shownLeft = Math.max(EDGE_MARGIN, left);
  const tailX = Math.min(Math.max(x - shownLeft, 12), w - 12);
  el.style.setProperty('--tail-x', `${tailX}px`);
}

function findTarget(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  const found = node.closest<HTMLElement>(TOOLTIP_SOURCE);
  if (!activeTarget) return found;

  // The active target's own `title` (and its ancestors') was moved away, so closest() can no longer see it.
  // While the pointer stays inside it, keep it; otherwise it would be dropped and re-adopted on every move (flicker).
  if (activeTarget.contains(node)) {
    // A titled descendant still carries its title: it takes over from the active target
    return found && found !== activeTarget && activeTarget.contains(found) ? found : activeTarget;
  }
  // Left the target: put its titles back first so the new element's ancestors can be found again
  releaseTitle();
  return node.closest<HTMLElement>(TOOLTIP_SOURCE);
}

/** Reads the pointer size again, so a changed Windows setting applies on the next focus without restarting. */
async function refreshCursorClearance(): Promise<void> {
  try {
    const size = await window.engineAPI?.getCursorBaseSize?.();
    if (size && Number.isFinite(size)) cursorSize = size;
  } catch {
    // Keep the current value when the main process cannot provide it.
  }
}

export function initInstantTooltips(): void {
  void refreshCursorClearance();
  window.addEventListener('focus', () => { void refreshCursorClearance(); });

  document.addEventListener('mousemove', (e) => {
    if (!isTooltipEnabled()) {
      // Off: the native title tooltip is used instead, so the titles stay in place
      releaseTitle();
      activeTarget = null;
      hide();
      return;
    }
    const target = findTarget(e.target);
    if (!target) {
      hide();
      return;
    }

    if (target !== activeTarget) {
      releaseTitle();
      activeTarget = target;
      activeText = adoptTitle(target);
      muted = false;
    } else if (muted) {
      // WHY moved away again: the click may have given the control a new title, which would show as a native tooltip
      if (target.hasAttribute('title')) {
        releaseTitle();
        activeText = adoptTitle(target);
      }
      return;
    } else if (target.dataset.instantTooltip) {
      // Read again on each move so text updated during hover is shown.
      activeText = target.dataset.instantTooltip;
    }

    if (!activeText) {
      hide();
      return;
    }

    // Suppressed: no box, but the title stays moved away (no native tooltip) until the pointer leaves the target
    if (tipRule(target, activeText, { x: e.clientX, y: e.clientY }) === 'suppress') {
      if (tip) tip.style.display = 'none';
      return;
    }

    // Text and visibility are written only when they change; the position follows at most once per frame
    const el = ensureTip();
    const changed = el.textContent !== activeText || el.style.display !== 'block';
    if (el.textContent !== activeText) el.textContent = activeText;
    if (el.style.display !== 'block') el.style.display = 'block';
    pointer = { x: e.clientX, y: e.clientY };
    if (changed) {
      // Newly shown or re-worded: place it now, so it never appears for a frame at its previous position
      place(e.clientX, e.clientY);
    } else if (!placeFrame) {
      placeFrame = requestAnimationFrame(() => {
        placeFrame = 0;
        if (activeTarget && pointer) place(pointer.x, pointer.y);
      });
    }
  }, { passive: true });

  // WHY: a click often moves or replaces its control, and the box would stay until the next mouse move. The title
  // stays moved away while the pointer is on the control, so neither tooltip comes back over it
  document.addEventListener('mousedown', () => {
    muted = true;
    if (tip) tip.style.display = 'none';
  }, true);
  // WHY watched: a control can be removed without any mouse event (a menu closed from the keyboard, a redrawn list)
  new MutationObserver(() => {
    if (activeTarget && !activeTarget.isConnected) hide();
  }).observe(document.body, { childList: true, subtree: true });

  document.documentElement.addEventListener('mouseleave', hide);
  window.addEventListener('blur', hide);
}
