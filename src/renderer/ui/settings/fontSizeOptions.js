/**
 * Font size choices: presets plus any own value in a range.
 * The toolbar select holds the value (a preset or one extra option for an own value); the settings page shows the
 * presets as segments and the exact value in a number input. One place for the numbers, so both screens agree.
 */

export const FONT_SIZE_PRESETS = [10, 12, 14, 16, 18, 20, 24, 32];
export const FONT_SIZE_MIN = 8;
export const FONT_SIZE_MAX = 72;
/** Sent with the size whenever it is shown anew; the interface scale popup follows it. */
export const FONT_SIZE_SHOWN_EVENT = 'app:editorFontSizeChanged';

/** An own value kept inside the range and rounded to a whole pixel; null when it is not a number. */
export function clampFontSize(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return null;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, n));
}

export function isPresetSize(px) {
  return FONT_SIZE_PRESETS.includes(Number(px));
}

/** Fills a select with the presets, plus the current own value when it is not a preset. Keeps the chosen value. */
export function fillFontSizeSelect(select, current) {
  if (!select) return;
  const px = clampFontSize(current ?? select.value);
  const sizes = [...FONT_SIZE_PRESETS];
  if (px !== null && !isPresetSize(px)) sizes.push(px);
  sizes.sort((a, b) => a - b);
  select.replaceChildren(...sizes.map((size) => new Option(`${size}px`, String(size))));
  if (px !== null) select.value = String(px);
}

/**
 * Draws the candidate buttons in the settings page: each shows its own number at that size, so the list is a preview.
 * Clicking one sets the number box (the caller listens to the box's change event).
 */
export function renderFontSizeChoices(container) {
  if (!container) return;
  container.replaceChildren(...FONT_SIZE_PRESETS.map((size) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'font-size-choice';
    button.dataset.fontSize = String(size);
    button.style.fontSize = size + 'px';
    button.textContent = String(size);
    return button;
  }));
}

/**
 * Shows px everywhere it is shown: the toolbar select (extra option for an own value), the candidate buttons
 * (none pressed for an own value) and the number input. Returns the value used.
 */
export function showFontSize(px, { toolbarSelect, choices, input }) {
  const size = clampFontSize(px);
  if (size === null) return null;
  if (toolbarSelect) fillFontSizeSelect(toolbarSelect, size);
  if (choices) {
    choices.querySelectorAll('[data-font-size]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.fontSize === String(size)));
    });
  }
  if (input) input.value = String(size);
  // Every path that sets the editor size passes here, so listeners need no polling (window is absent in node tests)
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(FONT_SIZE_SHOWN_EVENT, { detail: size }));
  return size;
}
