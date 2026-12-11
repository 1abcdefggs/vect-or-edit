/**
 * Low-overhead memoized Native TitleBarOverlay updater (Electron API integration)
 */
let lastSent = null;
let lastTheme = null;

// The caption buttons must be as high as the header strip (layout.css: --header-height, .app-header--minimized)
const HEADER_HEIGHT = 38;
const MINIMIZED_HEADER_HEIGHT = 30;

function sanitizeHexColor(color, defaultHex) {
  if (!color || typeof color !== 'string') return defaultHex;
  const clean = color.trim();
  if (clean.startsWith('#')) {
    if (clean.length === 4) {
      return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
    }
    if (clean.length >= 7) {
      return `#${clean.substring(1, 7)}`;
    }
  }
  return defaultHex;
}

function getContrastingSymbolColor(hexColor, isLightTheme) {
  if (!hexColor || typeof hexColor !== 'string') {
    return isLightTheme ? '#111111' : '#ffffff';
  }
  const cleanHex = hexColor.replace('#', '').trim();
  if (cleanHex.length >= 6) {
    const r = parseInt(cleanHex.substring(0, 2), 16);
    const g = parseInt(cleanHex.substring(2, 4), 16);
    const b = parseInt(cleanHex.substring(4, 6), 16);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.6 ? '#111111' : '#ffffff';
  }
  return isLightTheme ? '#111111' : '#ffffff';
}

export function updateNativeTitleBarOverlay(theme) {
  if (!window.engineAPI?.setTitleBarOverlay || !theme) return;
  lastTheme = theme;

  const defaultHex = theme.base === 'vs' ? '#f6f8fa' : '#171a1d';
  // The caption buttons sit on the app header strip (--header-bg), so they read as part of
  // the header. applyThemeToDOM() toggles .light-theme before this runs, so the value is current.
  const headerBg = getComputedStyle(document.documentElement).getPropertyValue('--header-bg');

  const headerColor = sanitizeHexColor(headerBg, defaultHex);
  const symbolColor = getContrastingSymbolColor(headerColor, theme.base === 'vs');

  const height = document.querySelector('.app-header--minimized') ? MINIMIZED_HEADER_HEIGHT : HEADER_HEIGHT;

  // Skip IPC dispatch if nothing changed (memoization)
  const key = `${headerColor}|${symbolColor}|${height}`;
  if (key === lastSent) return;

  // Remembered before the reply, so a quick second change is compared with this one; a failed call
  // (for example right at startup) is forgotten and retried by the next update.
  lastSent = key;
  const forget = () => { if (lastSent === key) lastSent = null; };
  window.engineAPI.setTitleBarOverlay({ color: headerColor, symbolColor, height })
    .then((res) => { if (res && res.success === false) forget(); })
    .catch(forget);
}

if (typeof window !== 'undefined') {
  window.addEventListener?.('app:headerHeightChanged', () => updateNativeTitleBarOverlay(lastTheme));
}
