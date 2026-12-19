/**
 * @api-source electron: BrowserWindow, app, nativeTheme, shell
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-11-19 (checked against the breaking-changes page; skill electron-api)
 */
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, nativeTheme, shell } from 'electron';
import { bindLoggerToWindow, captureRendererConsole } from './logger';
import { isLowMemory, logMemoryUse } from './memoryLog';
import { configDir } from './storageRoots';
import { handleTrusted, isTrustedUrl, setTrustedRenderer } from './ipcSecurity';

let mainWindowInstance: BrowserWindow | null = null;
let allowClose = false;

export function getMainWindow(): BrowserWindow | null {
  return mainWindowInstance;
}

// Colours shown before the renderer paints. They follow the appearance mode the user chose (startup-appearance.json),
// or the OS when that mode is 'system'. After startup the renderer updates the title bar from the active theme.
const STARTUP_COLORS = {
  // background: the page ground of the default theme, the same as --startup-bg (variables.css), so the splash keeps one tone
  dark: { background: '#1f2428', overlay: '#09131d', symbol: '#94a3b8' },
  light: { background: '#ffffff', overlay: '#f6f8fa', symbol: '#334155' }
} as const;

export type ColorMode = 'system' | 'light' | 'dark';
const COLOR_MODES: readonly ColorMode[] = ['system', 'light', 'dark'];

function startupFilePath(): string {
  return path.join(configDir(), 'startup-appearance.json');
}

/** The mode the user chose last time, written by the renderer. Unknown or missing means 'system'. */
export function readStoredColorMode(): ColorMode {
  try {
    const mode = JSON.parse(fs.readFileSync(startupFilePath(), 'utf8')).mode;
    return COLOR_MODES.includes(mode) ? mode : 'system';
  } catch {
    return 'system';
  }
}

export function saveColorMode(mode: ColorMode): void {
  const filePath = startupFilePath();
  const dir = path.dirname(filePath);
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    console.warn('[ColorMode] Could not create config directory:', err);
  }
  fs.writeFileSync(filePath, JSON.stringify({ mode }), 'utf8');
}

export function createWindow(preloadPath: string, rendererUrl: string, indexPath: string): BrowserWindow {
  const stored = readStoredColorMode();
  const useDark = stored === 'dark' || (stored === 'system' && nativeTheme.shouldUseDarkColors);
  const startup = useDark ? STARTUP_COLORS.dark : STARTUP_COLORS.light;
  const iconPath = app.isPackaged
    ? path.join(__dirname, '../renderer/assets/icon.png')
    : path.join(__dirname, '../../public/icon.png');

  // The dev server is trusted only in development; a packaged app trusts its bundled index.html alone
  setTrustedRenderer(app.isPackaged ? '' : (process.env.ELECTRON_RENDERER_URL || rendererUrl), indexPath);

  mainWindowInstance = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    icon: iconPath,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      // The preload only uses contextBridge, ipcRenderer, webFrame and webUtils, which the sandbox allows
      sandbox: true
    },
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: startup.overlay,
      symbolColor: startup.symbol,
      height: 38
    },
    autoHideMenuBar: true,
    show: false,
    backgroundColor: startup.background
  });

  bindLoggerToWindow(mainWindowInstance);

  // The caption buttons (minimize, maximize, close) can paint in the system colour for a moment before the first frame.
  // Apply the start colours again right before the window is shown, so a dark app does not flash white there.
  // No height here: the page may already have lowered it for a minimized header.
  const applyStartupOverlay = () => {
    if (process.platform !== 'win32' || !mainWindowInstance || mainWindowInstance.isDestroyed()) return;
    try {
      mainWindowInstance.setTitleBarOverlay({ color: startup.overlay, symbolColor: startup.symbol });
    } catch (err) {
      console.warn('[Window] Could not apply the start colours of the title bar:', err);
    }
  };
  applyStartupOverlay();

  mainWindowInstance.once('ready-to-show', () => {
    applyStartupOverlay();
    if (mainWindowInstance && !mainWindowInstance.isVisible()) {
      mainWindowInstance.show();
    }
  });

  // Fallback to guarantee window visibility in dev environments
  setTimeout(() => {
    if (mainWindowInstance && !mainWindowInstance.isVisible()) {
      mainWindowInstance.show();
    }
  }, 1500);

  // Security: Prevent arbitrary window opens & restrict to https/http external browser only
  mainWindowInstance.webContents.setWindowOpenHandler((details) => {
    try {
      const parsedUrl = new URL(details.url);
      if (['https:', 'http:'].includes(parsedUrl.protocol)) {
        shell.openExternal(details.url);
      } else {
        console.warn('[Security] Blocked untrusted external URL scheme:', details.url);
      }
    } catch (e) {
      console.warn('[Security] Malformed URL rejected:', details.url);
    }
    return { action: 'deny' };
  });

  // Security: Prevent in-app navigation to unauthorized URLs
  // Only the app's own page (dev server origin or the bundled index.html) may load; other file: URLs are blocked
  mainWindowInstance.webContents.on('will-navigate', (event, navigationUrl) => {
    if (isTrustedUrl(navigationUrl)) return;

    // Block unknown navigation and open safely in external browser if http(s)
    event.preventDefault();
    try {
      if (['https:', 'http:'].includes(new URL(navigationUrl).protocol)) {
        shell.openExternal(navigationUrl);
      }
    } catch {
      console.warn('[Security] Malformed navigation URL rejected:', navigationUrl);
    }
  });

  const targetUrl = process.env.ELECTRON_RENDERER_URL || rendererUrl;
  if (!app.isPackaged && targetUrl) {
    console.log('[Window] Loading renderer URL:', targetUrl);
    mainWindowInstance.loadURL(targetUrl).catch(e => {
      console.error("[Window] Failed to load renderer URL, falling back to file:", e);
      mainWindowInstance?.loadFile(indexPath).catch(err => console.error("[Window] Failed to load index file:", err));
    });
  } else {
    console.log('[Window] Loading index file:', indexPath);
    mainWindowInstance.loadFile(indexPath).catch(e => console.error("[Window] Failed to load index file:", e));
  }

  mainWindowInstance.webContents.on('did-finish-load', () => {
    console.log('[Window] Renderer did-finish-load');
    mainWindowInstance?.show();
    mainWindowInstance?.focus();
    if (!app.isPackaged) {
      mainWindowInstance?.webContents.openDevTools({ mode: 'detach' });
    }
    logMemoryUse(() => (mainWindowInstance && !mainWindowInstance.isDestroyed() ? mainWindowInstance.webContents.getOSProcessId() : null));
  });

  // Electron passes one details object (level, message, lineNumber, sourceId); the positional arguments are deprecated
  mainWindowInstance.webContents.on('console-message', (details) => {
    captureRendererConsole(details.level, details.message, details.sourceId, details.lineNumber);
  });

  mainWindowInstance.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`[Window] did-fail-load: ${errorCode} ${errorDescription} (${validatedURL})`);
  });

  mainWindowInstance.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[Window] render-process-gone:`, details);
  });


  // Register Window IPCs
  handleTrusted('window:minimize', () => {
    mainWindowInstance?.minimize();
    return true;
  });

  handleTrusted('system:isLowMemory', () => isLowMemory(process.getSystemMemoryInfo()));

  handleTrusted('window:toggleMaximize', () => {
    if (mainWindowInstance?.isMaximized()) {
      mainWindowInstance.unmaximize();
    } else {
      mainWindowInstance?.maximize();
    }
    return true;
  });

  // The × (and Alt+F4) first asks the renderer, which shows the close confirmation. Only window:close lets it through.
  mainWindowInstance.on('close', (event) => {
    if (allowClose) return;
    event.preventDefault();
    mainWindowInstance?.webContents.send('app:closeRequested');
  });

  handleTrusted('window:close', () => {
    allowClose = true;
    mainWindowInstance?.close();
    return true;
  });

  handleTrusted('window:isMaximized', () => {
    return mainWindowInstance?.isMaximized() || false;
  });

  return mainWindowInstance;
}
