import { t } from '../core/i18n';
import { readStorage, writeStorage } from '../core/storage.js';
import { DEFAULTS, STORAGE_KEYS } from '../core/constants.js';
import { FONT_SIZE_SHOWN_EVENT, clampFontSize } from './settings/fontSizeOptions.js';
import { dismissZoomNotice, shouldShowZoomNotice, showZoomNotice } from './notifications/zoomNotice';
import { frozenHintPlacement, type HintAnchor } from './zoomHintPlacement';
import {
  apparentFontPx, isTickLabelAlwaysShown, nextZoomStep, popupLeft, sampleCssPx, zoomKeyAction, type ZoomAction,
} from './zoomMath';

// The one way other parts (the View menu) change the interface scale, so limit, storage and display stay the same
let zoomControl: ((action: ZoomAction) => void) | null = null;
export function stepInterfaceZoom(action: ZoomAction): void {
  zoomControl?.(action);
}

export function initZoomControls(): void {
  const modalZoomSlider = document.getElementById('modalZoomSlider') as HTMLInputElement | null;

  if (!window.engineAPI?.setZoomFactor) return;

  const STORAGE_KEY = 'app_zoom_factor';
  const EXTENDED_KEY = 'app_zoom_extended';
  const MIN_ZOOM = 0.5;
  // Default range is 50-150%; the checkbox adds the 150-300% column
  const BASE_MAX = 1.5;
  const EXT_MAX = 3.0;
  const DEFAULT_ZOOM = 1.0;
  const STEP = 0.05;
  // Vertical geometry (header-extras.css): track 240px, thumb 28px. The thumb centre travels TRAVEL_PX above CENTRE_PX
  const TRAVEL_PX = 212;
  const CENTRE_PX = 16;
  const THUMB_PX = 28;
  const pxAt = (fraction: number): number => CENTRE_PX + fraction * TRAVEL_PX;

  let extended = false;
  try {
    extended = readStorage(EXTENDED_KEY) === '1';
  } catch (e) {
    console.error('Failed to load the 300% switch', e);
  }
  const maxZoom = (): number => (extended ? EXT_MAX : BASE_MAX);

  let currentZoom = DEFAULT_ZOOM;

  // Load from localStorage
  try {
    const saved = readStorage(STORAGE_KEY);
    if (saved) {
      const value = parseFloat(saved);
      if (!isNaN(value) && value >= MIN_ZOOM && value <= EXT_MAX) currentZoom = value;
    }
  } catch (e) {
    console.error('Failed to load zoom factor', e);
  }

  // The popup's columns: 50-150% and, when extended, 150-300% (its track is shown by the switch)
  interface ZoomColumn {
    track: HTMLElement;
    lo: number;
    hi: number;
  }
  const columns: ZoomColumn[] = [];
  document.querySelectorAll<HTMLElement>('#headerZoomBadge .header-zoom-track').forEach((track, index) => {
    columns.push(index === 0 ? { track, lo: MIN_ZOOM, hi: BASE_MAX } : { track, lo: BASE_MAX, hi: EXT_MAX });
  });
  // One thumb for both columns: it is moved into the column that holds the value
  const tracksEl = document.querySelector<HTMLElement>('#headerZoomBadge .header-zoom-tracks');
  const thumb = document.getElementById('headerZoomThumb');
  const thumbValue = thumb?.querySelector<HTMLElement>('.header-zoom-thumb__value') ?? null;
  const extCheck = document.getElementById('headerZoomExtend') as HTMLInputElement | null;
  const wrapHelp = document.getElementById('headerZoomWrapHelp');
  // Looked up once: showZoom runs on every pointer move of a drag
  const percentEl = document.getElementById('headerZoomPercent');
  const resetButton = document.getElementById('headerZoomReset');
  const openButton = document.getElementById('headerZoomButton');
  const closeButton = document.getElementById('headerZoomClose');
  const fontLine = document.getElementById('headerZoomFont');
  const sample = document.getElementById('headerZoomSample');
  let editorFontPx = clampFontSize(readStorage(STORAGE_KEYS.FONT_SIZE) || DEFAULTS.FONT_SIZE) ?? DEFAULTS.FONT_SIZE;
  // Moving the thumb to the other column blurs it for a moment; that must not count as leaving the popup
  let movingThumb = false;
  const renderFontLine = (value: number): void => {
    if (!fontLine) return;
    const percent = Math.round(value * 100);
    // At 100% the two sizes are the same, so only one is written
    fontLine.textContent = percent === 100
      ? t('header_zoom_editor_font', { size: editorFontPx })
      : t('header_zoom_editor_font_scaled', { size: editorFontPx, percent, actual: apparentFontPx(editorFontPx, value) });
  };
  const modalPercentEl = document.getElementById('modalZoomPercent');

  // The thumb's path runs up the first column, then up the second (the fold). p is in px above the bottom of the travel
  const pathAtValue = (value: number): number =>
    value <= BASE_MAX
      ? ((value - MIN_ZOOM) / (BASE_MAX - MIN_ZOOM)) * TRAVEL_PX
      : TRAVEL_PX + ((value - BASE_MAX) / (EXT_MAX - BASE_MAX)) * TRAVEL_PX;
  const valueAtPath = (p: number): number =>
    p <= TRAVEL_PX
      ? MIN_ZOOM + (p / TRAVEL_PX) * (BASE_MAX - MIN_ZOOM)
      : BASE_MAX + ((p - TRAVEL_PX) / TRAVEL_PX) * (EXT_MAX - BASE_MAX);
  const clampPath = (p: number): number => Math.min(Math.max(p, 0), extended ? 2 * TRAVEL_PX : TRAVEL_PX);
  const snap = (value: number): number => Math.round(value / STEP) * STEP;
  // A click in a column picks a 10% value: 5% marks are only 7-11px apart. Drag and wheel keep the 5% STEP
  const snapClick = (value: number): number => Math.round(value * 10) / 10;
  const fractionIn = (lo: number, hi: number, value: number): number => (value - lo) / (hi - lo);

  const clampZoom = (factor: number): number => Math.round(Math.min(Math.max(factor, MIN_ZOOM), maxZoom()) * 100) / 100;
  // The value a drag has reached but the window has not been zoomed to yet
  let pendingZoom: number | null = null;

  // Draws a value (thumb, bars, percentages). It does not zoom the window, so it can run on every pointer move
  function showZoom(value: number): void {
    const percent = `${Math.round(value * 100)}%`;
    if (percentEl) percentEl.textContent = percent;

    // Each column's bar is filled up to the value (fully filled when the value lies above it)
    columns.forEach((col) => {
      const shown = Math.min(Math.max(value, col.lo), col.hi);
      col.track.style.setProperty('--zoom-fill', `${fractionIn(col.lo, col.hi, shown) * 100}%`);
    });

    // The thumb sits in the second column only above 150%; 150% itself is the top of the first column
    const onSecond = value > BASE_MAX && columns.length > 1;
    const column = onSecond ? columns[1] : columns[0];
    if (thumb && thumbValue && column) {
      if (thumb.parentElement !== column.track) {
        const hadFocus = document.activeElement === thumb;
        movingThumb = true;
        column.track.appendChild(thumb);
        if (hadFocus) thumb.focus({ preventScroll: true });
        movingThumb = false;
      }
      const offset = pathAtValue(value) - (onSecond ? TRAVEL_PX : 0);
      thumb.style.bottom = `${pxAt(offset / TRAVEL_PX) - THUMB_PX / 2}px`;
      thumbValue.textContent = percent;
      thumb.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    }

    if (modalZoomSlider) {
      modalZoomSlider.max = maxZoom().toString();
      modalZoomSlider.value = value.toString();
      modalZoomSlider.style.setProperty('--zoom-fill', `${fractionIn(MIN_ZOOM, maxZoom(), value) * 100}%`);
    }
    if (modalPercentEl) modalPercentEl.textContent = percent;
    // visibility, not hidden: the button keeps its place, so nothing below it jumps
    if (resetButton) resetButton.style.visibility = Math.round(value * 100) === 100 ? 'hidden' : 'visible';
    renderFontLine(value);
  }

  function showExtended(): void {
    if (columns[1]) columns[1].track.hidden = !extended;
    if (wrapHelp) wrapHelp.hidden = !extended;
    thumb?.setAttribute('aria-valuemax', String(Math.round(maxZoom() * 100)));
  }

  function saveZoom(): void {
    try {
      writeStorage(STORAGE_KEY, currentZoom.toString());
    } catch (e) {
      // The zoom is applied already; only its memory for the next start is lost
      console.warn('Failed to save the zoom factor', e);
    }
  }

  function applyZoom(factor: number, notify = true, save = true): void {
    pendingZoom = null;
    currentZoom = clampZoom(factor);
    window.engineAPI?.setZoomFactor(currentZoom);
    if (save) saveZoom();
    showZoom(currentZoom);
    placeHint();
    renderSample();

    if (shouldShowZoomNotice(notify, isPopupOpen())) showZoomNotice(Math.round(currentZoom * 100));
    // One that is still up would show the old value
    else dismissZoomNotice();
  }

  const zoomBadge = document.getElementById('headerZoomBadge');
  const zoomHint = zoomBadge?.querySelector<HTMLElement>('.header-zoom-hint') ?? null;
  // Zooming scales the whole window, so the badge moves under a pointer that stays where it is. A wheel gesture that
  // started on the badge therefore keeps working for a moment after the pointer has slipped off it.
  const SESSION_MS = 1200;
  let sessionTimer: number | undefined;
  let pointerDown = false;
  // From the first zoom change until the popup closes, it is held where it was on screen (see zoomHintPlacement.ts)
  let hintAnchor: HintAnchor | null = null;
  // The window width in the anchor's zoom-free units, read before the zoom changes
  let anchorWindowWidth = 0;

  const isPopupOpen = (): boolean => !!zoomHint && getComputedStyle(zoomHint).display !== 'none';

  const holdHint = (): void => {
    if (hintAnchor || !zoomHint || !isPopupOpen()) return;
    const rect = zoomHint.getBoundingClientRect();
    hintAnchor = { left: rect.left * currentZoom, top: rect.top * currentZoom, factor: currentZoom };
    anchorWindowWidth = window.innerWidth * currentZoom;
  };
  const placeHint = (): void => {
    if (!zoomHint || !hintAnchor) return;
    const p = frozenHintPlacement(hintAnchor, currentZoom);
    zoomHint.classList.add('is-held');
    // The popup moves left only when it grows (the 300% column) past the window's right edge
    const rightmost = (anchorWindowWidth - (zoomHint.offsetWidth + 8) * hintAnchor.factor) / currentZoom;
    zoomHint.style.left = `${Math.min(p.left, rightmost)}px`;
    zoomHint.style.top = `${p.top}px`;
    zoomHint.style.transform = `scale(${p.scale})`;
  };
  // The sample shows the real size on screen, also while the popup is held and counter-scaled
  const renderSample = (): void => {
    if (sample) sample.style.fontSize = `${sampleCssPx(editorFontPx, currentZoom, hintAnchor?.factor ?? null)}px`;
  };
  const releaseHint = (): void => {
    hintAnchor = null;
    zoomHint?.classList.remove('is-held');
    zoomHint?.style.removeProperty('left');
    zoomHint?.style.removeProperty('top');
    zoomHint?.style.removeProperty('transform');
    renderSample();
  };
  // The value when the popup opened: Escape goes back to it. null while the popup is closed
  let openZoom: number | null = null;
  // A faint mark on the bar at that value
  const openMark = document.createElement('span');
  openMark.className = 'header-zoom-open-mark';
  openMark.setAttribute('aria-hidden', 'true');
  const showOpenMark = (value: number): void => {
    const column = columns[value > BASE_MAX && columns.length > 1 ? 1 : 0];
    if (!column) return;
    openMark.style.bottom = `${pxAt(fractionIn(column.lo, column.hi, value))}px`;
    // First child: the thumb and the scale are drawn over it
    column.track.prepend(openMark);
  };
  const noteOpen = (): void => {
    zoomBadge?.classList.remove('is-dismissed');
    // A notice that is still up would lie over the popup's scale
    dismissZoomNotice();
    if (openZoom === null) {
      openZoom = currentZoom;
      showOpenMark(openZoom);
      // Written anew on opening: at start-up the locale may not have been loaded yet
      renderFontLine(currentZoom);
    }
  };
  // The popup is closed once the pointer has left the badge and the popup and no gesture is running
  const releaseIfClosed = (): void => {
    if (pointerDown || zoomBadge?.matches(':hover, .is-zooming, .is-lingering, .is-keyboard')) return;
    releaseHint();
    openZoom = null;
  };
  // Gap between the title bar and the popup
  const POPUP_GAP = 4;
  // Place the popup under the title bar, left-aligned to the zoom button and kept inside the window
  const placePopup = (): void => {
    if (!zoomHint || !zoomBadge) return;
    const bar = (zoomBadge.closest('.app-header') ?? zoomBadge).getBoundingClientRect();
    const badge = zoomBadge.getBoundingClientRect();
    // In px, not vw: a held popup must not wrap anew when zooming shrinks the window's CSS width
    zoomHint.style.maxWidth = `${window.innerWidth - 16}px`;
    // Measured with the second column shown, so the 300% switch does not move the first one
    const second = columns[1]?.track;
    const secondHidden = second?.hidden ?? false;
    if (second) second.hidden = false;
    const fullWidth = zoomHint.offsetWidth;
    if (second) second.hidden = secondHidden;
    const left = popupLeft({
      buttonLeft: badge.left, buttonRight: badge.right,
      width: zoomHint.offsetWidth, fullWidth, windowWidth: window.innerWidth,
    });
    zoomHint.style.setProperty('--zoom-popup-left', `${left}px`);
    const popupTop = bar.bottom + POPUP_GAP;
    zoomHint.style.setProperty('--zoom-popup-top', `${popupTop}px`);
    zoomHint.style.setProperty('--zoom-gap', `${POPUP_GAP}px`);
    // The part of the gap above the popup that lies in the title bar is bridged under the button only
    zoomHint.style.setProperty('--zoom-bridge', `${Math.max(0, popupTop - badge.bottom)}px`);
    zoomHint.style.setProperty('--zoom-bridge-left', `${badge.left - left}px`);
    zoomHint.style.setProperty('--zoom-bridge-width', `${badge.width}px`);
  };
  // The popup stays for a moment after the pointer has left, so a pointer that strays can come back
  const LINGER_MS = 500;
  let lingerTimer: number | undefined;
  zoomBadge?.addEventListener('pointerenter', () => {
    window.clearTimeout(lingerTimer);
    zoomBadge.classList.remove('is-lingering');
    noteOpen();
    // A held popup keeps its place
    if (!hintAnchor) placePopup();
  });
  zoomBadge?.addEventListener('pointerleave', () => {
    window.clearTimeout(lingerTimer);
    zoomBadge.classList.add('is-lingering');
    lingerTimer = window.setTimeout(() => {
      zoomBadge.classList.remove('is-lingering');
      releaseIfClosed();
    }, LINGER_MS);
  });
  const keepZoomSession = (): void => {
    noteOpen();
    zoomBadge?.classList.add('is-zooming');
    // Placed and held once: a drag calls this on every pointer move, and measuring there would force a layout each time
    if (!hintAnchor) {
      placePopup();
      holdHint();
    }
    window.clearTimeout(sessionTimer);
    sessionTimer = window.setTimeout(() => {
      // A press that is still held (a slider thumb that stands still) keeps the session going
      if (pointerDown) {
        keepZoomSession();
        return;
      }
      zoomBadge?.classList.remove('is-zooming');
      releaseIfClosed();
    }, SESSION_MS);
  };
  // A press that is still held keeps the popup in place even after the session time has run out
  window.addEventListener('pointerdown', (e: PointerEvent) => {
    if (zoomBadge?.contains(e.target as Node)) pointerDown = true;
  }, true);
  const endPress = (): void => {
    if (!pointerDown) return;
    pointerDown = false;
    releaseIfClosed();
  };
  window.addEventListener('pointerup', endPress, true);
  window.addEventListener('pointercancel', endPress, true);
  // A release outside the window or a lost focus sends no pointerup: without these the press would stay "held" for good
  window.addEventListener('blur', endPress);
  window.addEventListener('pointermove', (e: PointerEvent) => {
    if (pointerDown && e.buttons === 0) endPress();
  }, true);
  // Zooming redraws the whole window, which is slower than a drag moves. The thumb is drawn at once; the window is
  // zoomed after that frame is on screen, only to the latest value, and not again until its own redraw is done
  let zoomQueued = false;
  const runPendingZoom = (): void => {
    if (pendingZoom === null) {
      zoomQueued = false;
      return;
    }
    requestAnimationFrame(() => window.setTimeout(() => {
      if (pendingZoom !== null && pendingZoom !== currentZoom) applyZoom(pendingZoom, false, false);
      else pendingZoom = null;
      requestAnimationFrame(runPendingZoom);
    }, 0));
  };
  const queueSliderZoom = (factor: number): void => {
    const value = clampZoom(factor);
    showZoom(value);
    pendingZoom = value;
    if (zoomQueued) return;
    zoomQueued = true;
    runPendingZoom();
  };
  // The end of a drag: zoom to the last value if it is still waiting, and remember it once
  const endSliderZoom = (): void => {
    if (pendingZoom !== null && pendingZoom !== currentZoom) applyZoom(pendingZoom, false, false);
    pendingZoom = null;
    saveZoom();
  };

  // The held popup is counter-scaled, so pointer distances are turned back into the track's own px
  const heightOnTrack = (clientY: number): number => {
    const track = columns[0]?.track;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    const scale = rect.height / track.offsetHeight || 1;
    return (rect.bottom - clientY) / scale;
  };
  // The value under a pointer position on the path (x picks the second column once it is shown)
  const pathAtPointer = (clientX: number, clientY: number): number => {
    const offset = heightOnTrack(clientY) - CENTRE_PX;
    const second = columns[1];
    const inSecond = extended && second !== undefined && clientX >= second.track.getBoundingClientRect().left;
    return inSecond ? TRAVEL_PX + offset : offset;
  };

  if (zoomBadge) {
    // Press and drag up or down on the badge to set the zoom step by step (each DRAG_PX_PER_STEP pixels is one STEP;
    // up = bigger, the same axis as the popup's slider).
    const DRAG_PX_PER_STEP = 12;
    const DRAG_START_PX = 4;
    let dragStartY = 0;
    let dragStartZoom = 1;
    let dragPressed = false;
    let dragMoved = false;
    zoomBadge.addEventListener('pointerdown', (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      // The popup's controls: a press there must not start a drag (pointer capture would also take their click)
      if (e.button !== 0 || target.closest('.header-zoom-extend, .header-zoom-close, .header-zoom-reset')) return;
      dragPressed = true;
      dragMoved = false;
      dragStartY = e.clientY;
      dragStartZoom = currentZoom;
      // Keep the drag on the badge when the pointer leaves it (the popup lies below it)
      zoomBadge.setPointerCapture(e.pointerId);
    });
    zoomBadge.addEventListener('pointermove', (e: PointerEvent) => {
      if (!dragPressed) return;
      const up = dragStartY - e.clientY;
      if (!dragMoved && Math.abs(up) < DRAG_START_PX) return;
      dragMoved = true;
      keepZoomSession();
      const steps = Math.trunc(up / DRAG_PX_PER_STEP);
      queueSliderZoom(dragStartZoom + steps * STEP);
    });
    const endDrag = (): void => {
      if (dragMoved) endSliderZoom();
      dragPressed = false;
      dragMoved = false;
    };
    zoomBadge.addEventListener('pointerup', endDrag);
    zoomBadge.addEventListener('pointercancel', endDrag);

    // Hover opens the popup; a click (or a tap) opens it the same way
    zoomBadge.addEventListener('click', (e: MouseEvent) => {
      // detail 0: Enter or Space on the button. The popup then stays open while the focus is inside it
      const byKeyboard = e.detail === 0 && e.target === openButton;
      if (byKeyboard) zoomBadge.classList.add('is-keyboard');
      keepZoomSession();
      if (byKeyboard) thumb?.focus();
    });
    // A mouse press must not take the focus from the editor
    [openButton, closeButton, resetButton].forEach((button) => button?.addEventListener('mousedown', (e) => e.preventDefault()));
    zoomBadge.addEventListener('focusout', (e: FocusEvent) => {
      if (movingThumb || !zoomBadge.classList.contains('is-keyboard')) return;
      const next = e.relatedTarget as Node | null;
      // No next element while the focus is still inside: the whole window lost focus, so the popup stays
      if (zoomBadge.contains(next ?? document.activeElement)) return;
      zoomBadge.classList.remove('is-keyboard');
      releaseIfClosed();
    });

    // Close (x): keeps the value. Its events must not reach the badge (reopen, reset)
    closeButton?.addEventListener('click', (e) => {
      e.stopPropagation();
      closePopup();
    });
    closeButton?.addEventListener('dblclick', (e) => e.stopPropagation());
    resetButton?.addEventListener('click', (e) => {
      e.stopPropagation();
      // The button hides at 100%, which would drop a keyboard user's focus out of the popup
      if (document.activeElement === resetButton) thumb?.focus();
      keepZoomSession();
      applyZoom(DEFAULT_ZOOM);
    });
    resetButton?.addEventListener('dblclick', (e) => e.stopPropagation());

    // Arrow keys and Home belong to the thumb only, so the editor keeps its own
    thumb?.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const action = e.key === 'ArrowUp' ? 'in' : e.key === 'ArrowDown' ? 'out' : e.key === 'Home' ? 'reset' : null;
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      stepZoom(action);
    });

    // Double-click on the badge or anywhere in the popup resets to the default zoom
    zoomBadge.addEventListener('dblclick', () => {
      if (currentZoom !== DEFAULT_ZOOM) {
        keepZoomSession();
        applyZoom(DEFAULT_ZOOM);
      }
    });

    // The thumb and the scale are inside the badge: a press there sets the value and must neither reset the zoom
    // nor start the badge drag. A press moves the thumb by the pointer's travel; a click on a tick is a press too.
    let thumbDragging = false;
    let thumbStartHeight = 0;
    let thumbStartPath = 0;
    let thumbMoved = false;
    // The number of the value a click would set is lit while the pointer is over a column
    let activeLabel: Element | null = null;
    const lightLabel = (label: Element | null): void => {
      if (label === activeLabel) return;
      activeLabel?.classList.remove('is-active');
      label?.classList.add('is-active');
      activeLabel = label;
    };
    const labelAt = (clientX: number, clientY: number): Element | null => {
      const path = clampPath(pathAtPointer(clientX, clientY));
      const percent = Math.round(snapClick(valueAtPath(path)) * 100);
      const column = columns[path > TRAVEL_PX ? 1 : 0];
      return column?.track.querySelector(`.header-zoom-tick-label[data-value="${percent}"]`) ?? null;
    };
    tracksEl?.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      thumbDragging = true;
      thumbMoved = false;
      thumbStartHeight = heightOnTrack(e.clientY);
      lightLabel(null);
      tracksEl.setPointerCapture(e.pointerId);
      keepZoomSession();
      // A press on the thumb only grabs it; a press elsewhere in a column jumps to the 10% value there
      if (!(e.target as HTMLElement).closest('.header-zoom-thumb')) {
        applyZoom(snapClick(valueAtPath(clampPath(pathAtPointer(e.clientX, e.clientY)))), false);
      }
      thumbStartPath = pathAtValue(currentZoom);
    });
    tracksEl?.addEventListener('pointermove', (e: PointerEvent) => {
      if (!thumbDragging) {
        const onThumb = (e.target as HTMLElement).closest('.header-zoom-thumb');
        lightLabel(onThumb ? null : labelAt(e.clientX, e.clientY));
        return;
      }
      if (e.buttons === 0) return;
      // A shaky click must not nudge the clicked value by 5%
      const travel = heightOnTrack(e.clientY) - thumbStartHeight;
      if (!thumbMoved && Math.abs(travel) < DRAG_START_PX) return;
      thumbMoved = true;
      keepZoomSession();
      const path = clampPath(thumbStartPath + travel);
      queueSliderZoom(snap(valueAtPath(path)));
    });
    const endThumbDrag = (): void => {
      if (thumbDragging && thumbMoved) endSliderZoom();
      thumbDragging = false;
    };
    tracksEl?.addEventListener('pointerup', endThumbDrag);
    tracksEl?.addEventListener('pointercancel', endThumbDrag);
    tracksEl?.addEventListener('pointerleave', () => lightLabel(null));
    // A click in the columns sets a value and must not reach the badge; a double-click does (reset, anywhere in the area)
    tracksEl?.addEventListener('click', (e) => e.stopPropagation());

    // The 300% switch is inside the popup too: its clicks must not reset the zoom
    const extLabel = extCheck?.closest<HTMLElement>('.header-zoom-extend');
    extLabel?.addEventListener('click', (e) => e.stopPropagation());
    extCheck?.addEventListener('change', () => {
      extended = extCheck.checked;
      try {
        writeStorage(EXTENDED_KEY, extended ? '1' : '0');
      } catch (e) {
        console.warn('Failed to save the 300% switch', e);
      }
      showExtended();
      keepZoomSession();
      applyZoom(currentZoom, false);
    });
  }

  // One step of the keys, the thumb and the View menu: the next multiple of 10%, or back to 100%
  function stepZoom(action: ZoomAction): void {
    // A shown popup is held before the window zooms, so it stays in place; a closed one is not opened
    if (isPopupOpen()) keepZoomSession();
    applyZoom(action === 'reset' ? DEFAULT_ZOOM : nextZoomStep(currentZoom, action === 'in' ? 1 : -1, MIN_ZOOM, maxZoom()));
  }
  zoomControl = stepZoom;
  // Capture and preventDefault: Electron's default menu has zoom roles on the same keys, one press must be one step
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    const action = zoomKeyAction(e);
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    stepZoom(action);
  }, true);

  window.addEventListener(FONT_SIZE_SHOWN_EVENT, (e) => {
    editorFontPx = (e as CustomEvent<number>).detail;
    renderFontLine(pendingZoom ?? currentZoom);
    renderSample();
  });
  window.addEventListener('app:languageChanged', () => renderFontLine(currentZoom));

  // Wheel zoom: Ctrl + wheel anywhere; a plain wheel on the badge or its popup, and shortly after (the session)
  window.addEventListener('wheel', (e: WheelEvent) => {
    const onZoom = !!zoomBadge && (zoomBadge.contains(e.target as Node) || zoomBadge.classList.contains('is-zooming'));
    if (!onZoom && !e.ctrlKey) return;
    e.preventDefault();
    if (onZoom) keepZoomSession();
    if (e.deltaY !== 0) applyZoom(currentZoom + (e.deltaY < 0 ? STEP : -STEP));
  }, { passive: false });

  // Closes the popup at once; it stays closed until the pointer comes back or the control is used again
  function closePopup(): void {
    if (!zoomBadge) return;
    window.clearTimeout(sessionTimer);
    window.clearTimeout(lingerTimer);
    const byKeyboard = zoomBadge.classList.contains('is-keyboard');
    zoomBadge.classList.remove('is-zooming', 'is-lingering', 'is-keyboard');
    // Back to the button before the popup is hidden, so a keyboard user does not lose the focus
    if (byKeyboard) openButton?.focus();
    zoomBadge.classList.add('is-dismissed');
    releaseHint();
    openZoom = null;
  }

  // Escape while the popup is open: back to the value it opened with, and close
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || openZoom === null || !zoomBadge?.matches(':hover, .is-zooming, .is-lingering, .is-keyboard')) return;
    if (zoomBadge.classList.contains('is-dismissed')) return;
    e.preventDefault();
    e.stopPropagation();
    if (openZoom !== currentZoom) applyZoom(openZoom, false);
    closePopup();
  }, true);

  modalZoomSlider?.addEventListener('input', () => queueSliderZoom(parseFloat(modalZoomSlider.value)));
  modalZoomSlider?.addEventListener('change', endSliderZoom);

  // Scale beside each column: a tick every 5% (every 10% long), numbers always at every 10% up to 150% and every 50%
  // above (isTickLabelAlwaysShown). The other 10% numbers are hidden until the pointer is on them.
  // Each 5% is 212px / (number of 5% steps in the column) of travel: about 10.6px in 50-150%, 7.1px in 150-300% (design note in docs).
  for (const col of columns) {
    const scaleEl = col.track.querySelector<HTMLElement>('.header-zoom-scale');
    if (!scaleEl) continue;
    const steps = Math.round((col.hi - col.lo) / STEP);
    for (let i = 0; i <= steps; i++) {
      const value = Math.round((col.lo + i * STEP) * 100);
      const major = isTickLabelAlwaysShown(value, Math.round(col.lo * 100));
      const tick = document.createElement('span');
      tick.className = value % 10 === 0 ? 'header-zoom-tick is-major' : 'header-zoom-tick';
      tick.style.bottom = `${pxAt(i / steps)}px`;
      scaleEl.appendChild(tick);
      if (value % 10 === 0) {
        const label = document.createElement('span');
        label.className = major ? 'header-zoom-tick-label' : 'header-zoom-tick-label is-minor';
        label.dataset.value = String(value);
        label.style.bottom = `${pxAt(i / steps)}px`;
        label.textContent = String(value);
        scaleEl.appendChild(label);
      }
    }
  }

  // The "Default" word sits on the outer side of the number 100, at the same height (the geometry is owned here)
  const defaultMark = document.getElementById('headerZoomDefaultMark');
  if (defaultMark && columns[0]) {
    columns[0].track.querySelector('.header-zoom-scale')?.appendChild(defaultMark);
    defaultMark.style.bottom = `${pxAt(fractionIn(columns[0].lo, columns[0].hi, DEFAULT_ZOOM))}px`;
  }

  // Show the 300% column and set the switch to the stored choice before the first paint of the value
  if (extCheck) extCheck.checked = extended;
  showExtended();

  // Apply initial zoom last: applyZoom places the held popup, whose helpers are defined above
  applyZoom(currentZoom, false, false);
}
