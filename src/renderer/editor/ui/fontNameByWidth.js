import { t } from '../../core/i18n.js';

// Window width (px) below which the toolbar shows short font names.
// Provisional: not measured on screen yet.
export const FONT_SHORT_NAME_MAX_WIDTH = 1440;

const FONT_OPTIONS = [
  { value: "'Source Serif 4', 'Noto Serif JP', Georgia, 'Times New Roman', serif", full: 'font_serif', short: 'font_serif_short' },
  { value: "'Source Sans 3', 'Noto Sans JP', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", full: 'font_sans_serif', short: 'font_sans_short' },
  { value: "'Source Code Pro', 'Cascadia Code', Consolas, Monaco, monospace", full: 'font_mono', short: 'font_mono_short' },
];

export function applyFontNames() {
  const select = document.getElementById('fontFamilySelect');
  if (!select) return;
  const useShort = window.innerWidth < FONT_SHORT_NAME_MAX_WIDTH;
  [...select.options].forEach((option) => {
    const def = FONT_OPTIONS.find((f) => f.value === option.value);
    if (def) option.textContent = t(useShort ? def.short : def.full);
  });
}

export function initFontNameByWidth() {
  applyFontNames();
  window.addEventListener('resize', applyFontNames);
  window.addEventListener('app:languageChanged', () => setTimeout(applyFontNames, 0));
}
