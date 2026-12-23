import { STORAGE_KEYS, DEFAULTS } from '../../core/constants.js';
import { readStorage } from '../../core/storage.js';
import { buildPillMenu, buildPatternAMenu } from './contextMenuBuilders.js';

let activeContextMenu = null;
// 'selection' (pill popover) or 'context' (right-click menu)
let activeMenuType = null;

export function removeContextMenu() {
  if (activeContextMenu) {
    activeContextMenu.remove();
    activeContextMenu = null;
    activeMenuType = null;
  }
}

// Selection changes may close the selection popover, but never a right-click menu
export function removeSelectionPopover() {
  if (activeMenuType === 'selection') removeContextMenu();
}

/**
 * Where the menu goes. When it would run past the bottom it flips above `avoidTopY` (the top of the text it must not cover),
 * or above y when there is no such text.
 */
function calculateMenuPosition(x, y, width, height, avoidTopY) {
  let left = x;
  let top = y;

  if (left < 10) left = 10;
  if (left + width > window.innerWidth - 15) {
    left = window.innerWidth - width - 15;
  }
  if (top + height > window.innerHeight - 30) {
    top = Math.max(40, (avoidTopY ?? y) - height - 10);
  }
  if (top < 40) top = 40;

  return { left, top };
}

/**
 * Places the right-click menu from its real size. With the candidates beside it, only the entries count for the menu's
 * place, so they stay where they are when the candidates arrive; the column takes the side that has room.
 */
function placeContextMenu(menu, x, y, avoidTopY) {
  const chips = menu.querySelector('.pill-quick-candidates');
  menu.classList.remove('candidates-right', 'candidates-left');
  if (chips) chips.style.top = '';
  const layoutButton = chips?.querySelector('.candidates-layout-button');
  if (layoutButton) layoutButton.style.display = '';
  const column = menu.candidatesLayout === 'right' ? chips : null;
  // WHY before measuring: as a column the candidates leave the menu's own size to the entries
  if (column) menu.classList.add('candidates-right');
  const place = () => {
    // WHY from the corner: near the right edge the menu would be measured narrower than it is
    menu.style.left = '0px';
    menu.style.top = '0px';
    const width = menu.offsetWidth || 280;
    const height = menu.offsetHeight || 320;
    const { left, top } = calculateMenuPosition(x, y, width, height, avoidTopY);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    return { left, top, width, height };
  };
  const { left, top, width, height } = place();
  if (!column) return;

  const columnWidth = column.offsetWidth || width;
  if (left + width + columnWidth > window.innerWidth - 15) {
    menu.classList.remove('candidates-right');
    if (left - columnWidth < 10) {
      // WHY not stored: no room here says nothing about the next opening
      // WHY hidden: the candidates stand above, so the button would offer what is already shown
      if (layoutButton) layoutButton.style.display = 'none';
      place();
      return;
    }
    menu.classList.add('candidates-left');
  }
  // The column starts at the menu's top; it moves up only when its end would leave the window or cover the selected line
  const limit = avoidTopY !== undefined && top + height <= avoidTopY ? avoidTopY - 10 : window.innerHeight - 30;
  const lift = Math.max(Math.min(0, limit - top - (column.offsetHeight || 0)), 40 - top);
  if (lift < 0) column.style.top = `${lift}px`;
}

export function showSelectionPopoverMenu(x, y, selectedText, onSelectCallback, triggerType = 'selection', avoidTopY) {
  removeContextMenu();
  if (triggerType === 'selection' && (!selectedText || !selectedText.trim())) return;

  const mode = readStorage(STORAGE_KEYS.SUGGEST_TRIGGER_MODE) || DEFAULTS.SUGGEST_TRIGGER_MODE;
  if (triggerType === 'selection' && mode === 'manual') return;

  let menu;
  let estWidth = 260;
  let estHeight = 36;
  // The chips come later and make the menu taller: it is placed again, so a menu above the selection does not cover it
  const onChips = () => {
    if (activeContextMenu !== menu) return;
    if (triggerType !== 'selection') {
      placeContextMenu(menu, x, y, avoidTopY);
      return;
    }
    const placed = calculateMenuPosition(x, y, estWidth, menu.offsetHeight || estHeight, avoidTopY);
    menu.style.left = `${placed.left}px`;
    menu.style.top = `${placed.top}px`;
  };

  if (triggerType === 'selection') {
    menu = buildPillMenu({
      selectedText,
      onSelectCallback,
      onDismiss: removeContextMenu,
      onChips
    }).menu;
  } else {
    menu = buildPatternAMenu({ selectedText, onDismiss: removeContextMenu, onChips });
  }

  if (triggerType === 'selection') {
    const { left, top } = calculateMenuPosition(x, y, estWidth, estHeight, avoidTopY);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  document.body.appendChild(menu);
  // The right-click menu is measured, so it is placed once it is in the page
  if (triggerType !== 'selection') placeContextMenu(menu, x, y, avoidTopY);
  activeContextMenu = menu;
  activeMenuType = triggerType === 'selection' ? 'selection' : 'context';
}

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') removeContextMenu();
  });
  document.addEventListener('click', (e) => {
    if (activeContextMenu && !activeContextMenu.contains(e.target)) {
      removeContextMenu();
    }
  });
}
