/**
 * Pure calculations of the interface scale popup (zoomController.ts). Kept free of the DOM so they can be tested.
 */

export type ZoomAction = 'in' | 'out' | 'reset';

/** The next multiple of 10% above or below the factor, kept inside the range. */
export function nextZoomStep(factor: number, direction: 1 | -1, min: number, max: number): number {
  // Rounded to whole percent first: 1.1 * 10 is 11.000000000000002
  const tens = Math.round(factor * 100) / 10;
  const next = (direction > 0 ? Math.floor(tens) + 1 : Math.ceil(tens) - 1) / 10;
  return Math.min(Math.max(next, min), max);
}

/** The scale action of a key press, or null. Shift is allowed because "+" needs it on most layouts. */
export function zoomKeyAction(e: { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): ZoomAction | null {
  // AltGr arrives as Ctrl+Alt and types characters, so Alt is refused
  if (!e.ctrlKey || e.altKey || e.metaKey) return null;
  // The key value covers the numpad too, and leaves Ctrl+Insert (numpad 0 without NumLock) as copy
  if (e.key === '+' || e.key === '=') return 'in';
  if (e.key === '-') return 'out';
  return e.key === '0' ? 'reset' : null;
}

/** Numbers that are always shown: every 10% in the 50-150% column, every 50% in the 150-300% column. */
export function isTickLabelAlwaysShown(percent: number, columnFromPercent: number): boolean {
  return percent % (columnFromPercent < 150 ? 10 : 50) === 0;
}

export interface PopupLeftInput {
  buttonLeft: number;
  buttonRight: number;
  /** Width as shown now, and with the second column shown. */
  width: number;
  fullWidth: number;
  windowWidth: number;
}

/**
 * Left edge of the popup. It is clamped with the full width, so switching the second column does not move the first,
 * but the shown popup always reaches under the button.
 */
export function popupLeft(p: PopupLeftInput, margin = 8): number {
  const clamped = Math.min(p.buttonLeft, p.windowWidth - p.fullWidth - margin);
  return Math.max(margin, clamped, Math.min(p.buttonRight - p.width, p.windowWidth - p.width - margin));
}

/** The size the editor text appears at, in whole px. */
export function apparentFontPx(fontPx: number, zoom: number): number {
  return Math.round(fontPx * zoom);
}

/** CSS font size of the sample. A held popup is counter-scaled to the zoom it was held at, so the sample makes up for it. */
export function sampleCssPx(fontPx: number, zoom: number, heldAtZoom: number | null): number {
  return fontPx * zoom / (heldAtZoom ?? zoom);
}
