/**
 * AutoSave Manager - Plan A (Clear SAVE vs AUTO)
 */
import { STORAGE_KEYS, TIMINGS } from '../../core/constants.js';
import { readStorage } from '../../core/storage.js';
import { t } from '../../core/i18n.js';
import { editorEvents } from '../core/editorEvents.js';
import { getActiveTab } from '../tabs/tabState.js';
import { commitTabToFile } from '../io/tabCommit.js';
import { showToast } from '../../ui/notifications/toastManager.js';
import { syncSettingsToBackend } from '../../ui/settings/settingsState.js';

const adhap = {
  BASE_DELAY_MS: TIMINGS.AUTO_SAVE_BASE_MS || 1500,
  STATUS_NOTIFICATION_MS: 1500,
  MIN_DELAY_MS: 500,
  MAX_DELAY_MS: 3600000
};

/** The pause after typing stops before the save, as the user set it (default 1.5 seconds). */
export function getAutoSaveDelayMs() {
  const stored = Number(readStorage(STORAGE_KEYS.AUTO_SAVE_DELAY));
  const ms = Number.isFinite(stored) && stored > 0 ? stored : adhap.BASE_DELAY_MS;
  return Math.min(adhap.MAX_DELAY_MS, Math.max(adhap.MIN_DELAY_MS, ms));
}

/** Stores the pause in milliseconds, kept within the allowed range. */
export function setAutoSaveDelayMs(ms) {
  const clamped = Math.min(adhap.MAX_DELAY_MS, Math.max(adhap.MIN_DELAY_MS, Math.round(ms)));
  localStorage.setItem(STORAGE_KEYS.AUTO_SAVE_DELAY, String(clamped));
}

export const AUTO_SAVE_DELAY_RANGE_MS = { min: adhap.MIN_DELAY_MS, max: adhap.MAX_DELAY_MS };

const autoSaveTimers = new Map();
/** Tabs whose file write is in progress; a new line does not start a second write meanwhile. */
const savingTabs = new Set();
/** Tabs whose latest write failed. The failure toast shows once per streak, not on every keystroke. */
const failingTabs = new Set();
let domCache = {};

function getDomElements() {
  if (!domCache.menuToggle) domCache.menuToggle = document.getElementById('btnAutoSaveToggle');
  if (!domCache.menuSwitch) domCache.menuSwitch = document.getElementById('autoSaveMenuSwitch');
  if (!domCache.fileMenuToggle) domCache.fileMenuToggle = document.getElementById('menuItemAutoSave');
  if (!domCache.labelEl) domCache.labelEl = document.getElementById('btnSaveLabel');
  if (!domCache.saveInd) domCache.saveInd = document.getElementById('statusSaveIndicator');
  if (!domCache.ledDot) domCache.ledDot = document.getElementById('autoSaveLedDot');
  if (!domCache.btnSave) domCache.btnSave = document.getElementById('btnSave');
  return domCache;
}

/** A trigger is on unless it was stored as off; a missing key follows the older single AutoSave flag. */
function isTriggerOn(key) {
  const stored = readStorage(key);
  if (stored === null) return readStorage(STORAGE_KEYS.AUTO_SAVE) !== 'false';
  return stored !== 'false';
}

/** Saves a pause after typing stops (about 1.5 seconds). */
export function isIdleAutoSaveEnabled() {
  return isTriggerOn(STORAGE_KEYS.AUTO_SAVE_IDLE);
}

/** Saves at each new line. */
export function isNewlineAutoSaveEnabled() {
  return isTriggerOn(STORAGE_KEYS.AUTO_SAVE_NEWLINE);
}

/**
 * The master AutoSave switch, stored on its own. Turning it off keeps the two triggers as the user set them;
 * a missing key follows the triggers (older settings).
 */
export function isAutoSaveSwitchOn() {
  const stored = readStorage(STORAGE_KEYS.AUTO_SAVE);
  if (stored === null) return isIdleAutoSaveEnabled() || isNewlineAutoSaveEnabled();
  return stored !== 'false';
}

/** AutoSave saves while the master switch is on and at least one trigger is on. */
export function isAutoSaveEnabled() {
  return isAutoSaveSwitchOn() && (isIdleAutoSaveEnabled() || isNewlineAutoSaveEnabled());
}

/** Stores the two triggers only; the master switch is not changed. */
export function setTriggerChoices({ idle, newline }) {
  localStorage.setItem(STORAGE_KEYS.AUTO_SAVE_IDLE, String(idle));
  localStorage.setItem(STORAGE_KEYS.AUTO_SAVE_NEWLINE, String(newline));
}

/** Stores both triggers and the master switch (the first-run switches use this). */
export function setTriggers({ idle, newline }) {
  setTriggerChoices({ idle, newline });
  localStorage.setItem(STORAGE_KEYS.AUTO_SAVE, String(idle || newline));
}

/**
 * Turns the master switch on or off. Off keeps the triggers. On with no trigger chosen turns both on,
 * so the switch does something when it is turned on.
 */
export function setAutoSaveEnabled(enabled) {
  if (enabled && !isIdleAutoSaveEnabled() && !isNewlineAutoSaveEnabled()) {
    setTriggerChoices({ idle: true, newline: true });
  }
  localStorage.setItem(STORAGE_KEYS.AUTO_SAVE, String(enabled));
  syncSettingsToBackend();
  updateAutoSaveUI();
}

let savedIndicatorTimer = null;

/** Flashes "Saved" in the status bar; repeated autosaves restart the fade instead of cutting it short. */
function showSavedIndicator() {
  const { saveInd } = getDomElements();
  if (!saveInd) return;
  saveInd.textContent = t('status_saved');
  saveInd.style.opacity = '1';
  clearTimeout(savedIndicatorTimer);
  savedIndicatorTimer = setTimeout(() => {
    saveInd.style.opacity = '0';
  }, adhap.STATUS_NOTIFICATION_MS);
}

/** 'off', 'on', 'pending' (no file yet) or 'blocked' (a restored file that only an explicit save may write) */
export function autoSaveState(enabled, tab) {
  if (!enabled) return 'off';
  if (!tab?.filePath) return 'pending';
  return tab.noAutoSave ? 'blocked' : 'on';
}

/**
 * Shows the AutoSave state on the save button: label AUTO or SAVE, the LED colour (CSS state class),
 * the tooltip, and the check mark of the save menu item.
 */
export function updateAutoSaveUI() {
  // The settings page follows the toolbar switch
  window.dispatchEvent(new CustomEvent('app:autosaveChanged'));
  const enabled = isAutoSaveEnabled();
  const { menuToggle, menuSwitch, fileMenuToggle, ledDot, labelEl, btnSave } = getDomElements();
  fileMenuToggle?.setAttribute('aria-checked', String(enabled));
  const activeTab = typeof getActiveTab === 'function' ? getActiveTab() : null;
  const filePath = activeTab?.filePath || '';

  const status = autoSaveState(enabled, activeTab);
  // A blocked tab looks like one that is waiting for a save; only the tooltip names the reason
  const state = status === 'blocked' ? 'pending' : status;
  const tooltip = t(`autosave_state_${status}`, { path: filePath });

  if (labelEl) labelEl.textContent = state === 'on' ? t('btn_save_auto') : (state === 'pending' ? t('btn_save_as') : t('common_save'));
  if (btnSave) btnSave.dataset.autosaveState = state;
  if (ledDot) {
    ledDot.className = `status-led-dot autosave-led is-${state}`;
    ledDot.title = tooltip;
  }
  if (btnSave) btnSave.title = `${t('btn_save_title')}\n${tooltip}`;
  if (menuToggle) {
    menuToggle.setAttribute('aria-checked', String(enabled));
    menuToggle.classList.toggle('is-checked', enabled);
  }
  if (menuSwitch) menuSwitch.setAttribute('aria-checked', String(enabled));
}

export function initAutoSaveControls() {
  const { menuToggle } = getDomElements();
  if (menuToggle) {
    menuToggle.addEventListener('click', () => setAutoSaveEnabled(!isAutoSaveEnabled()));
  }
  updateAutoSaveUI();
  editorEvents.on('onTabRenderNeeded', () => updateAutoSaveUI());
  window.addEventListener('app:languageChanged', () => updateAutoSaveUI());
}

async function executeSave(tab) {
  if (!tab || !tab.model) return;
  if (!tab.filePath) return;

  savingTabs.add(tab.id);
  let result;
  try {
    result = await commitTabToFile(tab);
  } finally {
    savingTabs.delete(tab.id);
  }
  editorEvents.emit('onTabRenderNeeded');

  if (result.ok) {
    failingTabs.delete(tab.id);
    showSavedIndicator();
  } else if (!result.canceled) {
    reportAutoSaveFailure(tab, result.error);
  }
}

function reportAutoSaveFailure(tab, error) {
  console.warn('[AutoSave] Save failed:', error);
  if (failingTabs.has(tab.id)) return;
  failingTabs.add(tab.id);
  showToast(t('save_failed'), 'error');
}

export function triggerAdaptiveAutoSave(tab, immediate = false) {
  if (!isAutoSaveEnabled() || !tab || !tab.model) return;
  // Auto save writes only to a file the user has chosen; unsaved text is kept as a draft (draftStore.js)
  // A restored file that could not be read is written only by an explicit save
  if (!tab.filePath || tab.noAutoSave) return;

  if (autoSaveTimers.has(tab.id)) {
    clearTimeout(autoSaveTimers.get(tab.id));
  }

  if (immediate && isNewlineAutoSaveEnabled()) {
    // A new line saves at once, but not while an earlier save of this tab is still writing: repeated Enter presses do not queue more writes
    if (!savingTabs.has(tab.id)) executeSave(tab);
    return;
  }

  // A new line with only the pause trigger on waits for the pause, like any other edit
  if (!isIdleAutoSaveEnabled()) return;

  const timer = setTimeout(() => executeSave(tab), getAutoSaveDelayMs());
  autoSaveTimers.set(tab.id, timer);
}
