import { t } from '../core/i18n';
import { readStorage, writeStorage } from '../core/storage.js';
import { showToast } from './notifications/toastManager';
import { frozenHintPlacement, type HintAnchor } from './zoomHintPlacement';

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
      if (thumb.parentElement !== column.track) column.track.appendChild(thumb);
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
  }

  function showExtended(): void {
    if (columns[1]) columns[1].track.hidden = !extended;
    if (wrapHelp) wrapHelp.hidden = !extended;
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

    if (notify) {
      showToast(t('toast_zoom', { percent: Math.round(currentZoom * 100) }), 'info');
    }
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

  const holdHint = (): void => {
    if (hintAnchor || !zoomHint || getComputedStyle(zoomHint).display === 'none') return;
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
  const releaseHint = (): void => {
    hintAnchor = null;
    zoomHint?.classList.remove('is-held');
    zoomHint?.style.removeProperty('left');
    zoomHint?.style.removeProperty('top');
    zoomHint?.style.removeProperty('transform');
  };
  // The value when the popup opened: Escape goes back to it. null while the popup is closed
  let openZoom: number | null = null;
  const noteOpen = (): void => {
    zoomBadge?.classList.remove('is-dismissed');
    openZoom ??= currentZoom;
  };
  // The popup is closed once the pointer has left the badge and the popup and no gesture is running
  const releaseIfClosed = (): void => {
    if (pointerDown || zoomBadge?.matches(':hover, .is-zooming, .is-lingering')) return;
    releaseHint();
    openZoom = null;
  };
  // Place the popup under the title bar, left-aligned to the zoom button and kept inside the window's right edge
  const placePopup = (): void => {
    if (!zoomHint || !zoomBadge) return;
    const bar = (zoomBadge.closest('.app-header') ?? zoomBadge).getBoundingClientRect();
    const badge = zoomBadge.getBoundingClientRect();
    const width = zoomHint.offsetWidth;
    const left = Math.max(8, Math.min(badge.left, window.innerWidth - width - 8));
    zoomHint.style.setProperty('--zoom-popup-left', `${left}px`);
    const popupTop = bar.bottom + 4;
    zoomHint.style.setProperty('--zoom-popup-top', `${popupTop}px`);
    zoomHint.style.setProperty('--zoom-bridge', `${Math.max(0, popupTop - badge.bottom)}px`);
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
      if (e.button !== 0 || target.closest('.header-zoom-extend')) return;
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
    zoomBadge.addEventListener('click', () => keepZoomSession());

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

  // Wheel zoom: Ctrl + wheel anywhere; a plain wheel on the badge or its popup, and shortly after (the session)
  window.addEventListener('wheel', (e: WheelEvent) => {
    const onZoom = !!zoomBadge && (zoomBadge.contains(e.target as Node) || zoomBadge.classList.contains('is-zooming'));
    if (!onZoom && !e.ctrlKey) return;
    e.preventDefault();
    if (onZoom) keepZoomSession();
    if (e.deltaY !== 0) applyZoom(currentZoom + (e.deltaY < 0 ? STEP : -STEP));
  }, { passive: false });

  // Escape while the popup is open: back to the value it opened with, and close
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || openZoom === null || !zoomBadge?.matches(':hover, .is-zooming, .is-lingering')) return;
    if (zoomBadge.classList.contains('is-dismissed')) return;
    e.preventDefault();
    e.stopPropagation();
    window.clearTimeout(sessionTimer);
    window.clearTimeout(lingerTimer);
    if (openZoom !== currentZoom) applyZoom(openZoom, false);
    zoomBadge.classList.remove('is-zooming', 'is-lingering');
    zoomBadge.classList.add('is-dismissed');
    releaseHint();
    openZoom = null;
  }, true);

  modalZoomSlider?.addEventListener('input', () => queueSliderZoom(parseFloat(modalZoomSlider.value)));
  modalZoomSlider?.addEventListener('change', endSliderZoom);

  // Scale beside each column: a tick every 5% (every 10% long), a number at every 100% (50, 150, 250).
  // The other 10% numbers are hidden until the pointer is on them.
  // Each 5% is 212px / (number of 5% steps in the column) of travel: about 10.6px in 50-150%, 7.1px in 150-300% (design note in docs).
  for (const col of columns) {
    const scaleEl = col.track.querySelector<HTMLElement>('.header-zoom-scale');
    if (!scaleEl) continue;
    const steps = Math.round((col.hi - col.lo) / STEP);
    for (let i = 0; i <= steps; i++) {
      const value = Math.round((col.lo + i * STEP) * 100);
      // The 150% at the start of the 150-300% column is the same mark as the end of the first column: no second label
      const major = value % 100 === 50 && !(col.lo > MIN_ZOOM && i === 0);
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

  // Show the 300% column and set the switch to the stored choice before the first paint of the value
  if (extCheck) extCheck.checked = extended;
  showExtended();

  // Apply initial zoom last: applyZoom places the held popup, whose helpers are defined above
  applyZoom(currentZoom, false, false);
}
