/**
 * Settings-page controls for features that also live in the window: autosave, the AI assistants,
 * and the log panel at startup. Each control reads and writes through the same functions the window
 * uses, and follows the window when it changes the value, so the two never disagree.
 */
import { t } from '../../core/i18n.js';
import { renderStoredLogs } from '../console/systemConsoleManager.js';
import { aiManager } from '../../core/aiStateManager.js';
import { settingsStore } from '../../core/settingsStore.js';
import { showToast } from '../notifications/toastManager.js';
import { syncSettingsToBackend } from './settingsState.js';
import { setSettingRowLocked, applySuggestFunctionLock } from './settingsLocks.js';
import { readStorage } from '../../core/storage.js';
import { STORAGE_KEYS } from '../../core/constants.js';
import { llmSwitchReasonKey, llmSwitchNoteKey } from './llmSwitchLock.js';
import { getChatPlacement, setChatPlacement } from '../ai/chatPlacement.js';
import {
  DELAY_PRESETS_MS,
  UNIT_MS,
  formatDelayAmount
} from './autoSaveDelayOptions.js';
import { isLayoutRemembered, setLayoutRemembered } from '../layout/layoutMemory.js';
import {
  getAutoSaveDelayMs,
  setAutoSaveDelayMs,
  isAutoSaveSwitchOn,
  isIdleAutoSaveEnabled,
  isNewlineAutoSaveEnabled,
  setAutoSaveEnabled,
  setTriggerChoices,
  updateAutoSaveUI
} from '../../editor/ui/autoSaveManager.js';
import { getDraftMode, setDraftMode } from '../../editor/io/draftStore.js';
import { tabs } from '../../editor/tabs/tabState.js';

const LOGS_PATH = 'system.collapseLogsOnStartup';
const LOG_TIME_PATH = 'system.logTimeFormat';
const LOG_TIME_ZONE_PATH = 'system.logTimeZone';
const LOG_LANGUAGE_PATH = 'system.logLanguage';
const LOG_SAVE_PATH = 'system.logSaveMode';
const onOff = (value) => (value ? 'on' : 'off');

/** Where unsaved text is kept: an encrypted draft file, or memory only */
function bindDraftMode() {
  const select = document.getElementById('modalDraftModeSelect');
  if (!select) return;
  // The two options are the choice itself: each button sets the (hidden) select, and the select's value marks the one in use
  const options = document.querySelectorAll('#modalDraftModeSelect ~ .draft-options .draft-option');
  const syncOptions = () => options.forEach((b) => {
    const on = b.dataset.value === select.value;
    b.setAttribute('aria-checked', String(on));
    b.classList.toggle('is-lit', on);
  });
  const refresh = async () => { select.value = await getDraftMode(); syncOptions(); };
  options.forEach((b) => b.addEventListener('click', () => {
    select.value = b.dataset.value;
    select.dispatchEvent(new Event('change'));
  }));
  select.addEventListener('change', () => {
    setDraftMode(select.value === 'memory' ? 'memory' : 'encrypted', tabs);
    syncSettingsToBackend();
    syncOptions();
  });
  window.addEventListener('app:openSettings', refresh);
  void refresh();
}

function bindAutoSave() {
  const all = document.getElementById('modalAutoSaveSelect');
  const idle = document.getElementById('modalAutoSaveIdleSelect');
  const newline = document.getElementById('modalAutoSaveNewlineSelect');
  const delayMin = document.getElementById('modalAutoSaveDelayMin');
  const delaySec = document.getElementById('modalAutoSaveDelaySec');
  const chips = document.getElementById('modalAutoSaveDelayChips');
  if (!all || !idle || !newline || !delayMin || !delaySec || !chips) return;

  // The pause is stored in milliseconds. The chips and the typed value are two ways to set it; both show the same value.
  const defaultDelayMs = DELAY_PRESETS_MS[0]; // the app default, see autoSaveDelayOptions.js
  const chipLabel = (ms) => `${formatDelayAmount(ms)}${ms === defaultDelayMs ? t('opt_default_mark') : ''}`;
  const syncChips = () => {
    const current = getAutoSaveDelayMs();
    chips.querySelectorAll('button').forEach((b) => b.classList.toggle('is-lit', Number(b.dataset.ms) === current));
  };
  const buildChips = () => {
    const chipFor = (ms) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'delay-chip';
      chip.dataset.ms = String(ms);
      chip.textContent = chipLabel(ms);
      chip.addEventListener('click', () => {
        setAutoSaveDelayMs(ms);
        syncSettingsToBackend();
        showDelay(getAutoSaveDelayMs());
      });
      return chip;
    };
    // Two columns under the typed fields: minutes on the left, seconds on the right
    const column = (values) => {
      const box = document.createElement('div');
      box.className = 'delay-column';
      box.append(...values.map(chipFor));
      return box;
    };
    chips.replaceChildren(
      column(DELAY_PRESETS_MS.filter((ms) => ms >= UNIT_MS.min)),
      column(DELAY_PRESETS_MS.filter((ms) => ms < UNIT_MS.min))
    );
  };
  // Minutes and seconds are two fields; the stored value is their sum in milliseconds
  const showDelay = (ms) => {
    const totalSec = ms / UNIT_MS.sec;
    delayMin.value = String(Math.floor(totalSec / 60));
    const sec = totalSec % 60;
    delaySec.value = Number.isInteger(sec) ? String(sec) : sec.toFixed(1);
    syncChips();
  };
  const commitDelay = () => {
    const minutes = Number(delayMin.value.trim() === '' ? 0 : delayMin.value);
    const seconds = Number(delaySec.value.trim() === '' ? 0 : delaySec.value);
    if (Number.isFinite(minutes) && Number.isFinite(seconds)) {
      setAutoSaveDelayMs(Math.round(minutes * UNIT_MS.min + seconds * UNIT_MS.sec));
    }
    syncSettingsToBackend();
    showDelay(getAutoSaveDelayMs());
  };

  // With Autosave off, the trigger and the wait do nothing: those rows are locked and say why in text.
  // The wait also needs "Save when typing pauses" on.
  const delayRow = delayMin.closest('[data-setting-row]');
  const delayReason = document.getElementById('autoSaveDelayReason');
  const offReason = document.getElementById('autoSaveOffReason');
  const syncDelayState = () => {
    const masterOff = all.value !== 'on';
    const idleOff = idle.value !== 'on';
    setSettingRowLocked('modalAutoSaveIdleSelect', masterOff);
    setSettingRowLocked('modalAutoSaveNewlineSelect', masterOff);
    if (offReason) offReason.hidden = !masterOff;
    const inactive = masterOff || idleOff;
    delayRow?.classList.toggle('is-inactive', inactive);
    if (delayReason) delayReason.hidden = masterOff || !idleOff;
    delayRow?.querySelectorAll('input, select, button').forEach((el) => {
      if (!el.closest('[data-setting-text]')) el.disabled = inactive; // the info button of the label stays usable
    });
  };

  // The heading names the state in words (ON or OFF), next to its title, so the state reads without the switch
  const heading = document.getElementById('autosaveCardHeading');
  const stateBadge = document.createElement('span');
  stateBadge.className = 'card-badge';
  heading?.insertBefore(stateBadge, heading.querySelector('.card-collapse-btn'));
  const syncStateBadge = () => {
    stateBadge.textContent = t(all.value === 'on' ? 'opt_toggle_on' : 'opt_toggle_off');
    stateBadge.dataset.state = all.value === 'on' ? 'on' : 'off';
  };

  const refresh = () => {
    all.value = onOff(isAutoSaveSwitchOn());
    idle.value = onOff(isIdleAutoSaveEnabled());
    newline.value = onOff(isNewlineAutoSaveEnabled());
    showDelay(getAutoSaveDelayMs());
    syncDelayState();
    syncStateBadge();
  };
  buildChips();
  refresh();
  // The default mark is a translated word
  window.addEventListener('app:languageChanged', () => { buildChips(); refresh(); });
  // The toolbar switch changes the same values
  window.addEventListener('app:autosaveChanged', refresh);

  all.addEventListener('change', () => {
    setAutoSaveEnabled(all.value === 'on');
    syncDelayState();
    syncStateBadge();
  });
  window.addEventListener('app:languageChanged', syncStateBadge);
  const saveTriggers = () => {
    setTriggerChoices({ idle: idle.value === 'on', newline: newline.value === 'on' });
    syncSettingsToBackend();
    updateAutoSaveUI();
    syncDelayState();
  };
  idle.addEventListener('change', saveTriggers);
  newline.addEventListener('change', saveTriggers);
  // The typed minutes and seconds: kept to the allowed range by setAutoSaveDelayMs; text that is not a number shows the stored value again
  delayMin.addEventListener('change', commitDelay);
  delaySec.addEventListener('change', commitDelay);
}

function bindAssistants() {
  const master = document.getElementById('modalLlmSwitchSelect');
  const embedding = document.getElementById('modalEmbeddingAssistantSelect');
  if (!master || !embedding) return;

  // "master" is the settings-page control of the LLM switch (it keeps its element id until the rename in planned.csv S04).
  // The two switches are independent.
  // The switch cannot be turned on before a provider is chosen and its key is stored (the same condition as the title-bar
  // button): it is locked and the text under it says which step is missing. Only the control is locked, so the text stays readable.
  // The switch sits in the card heading now (card-head-master), so the row holds the text and the lock note
  const masterRow = document.getElementById('llmSwitchRow');
  const masterReason = document.getElementById('llmSwitchReason');
  // The missing step also stands beside the switch, where the eye goes after pressing it; the full reason stays in the text block
  const syncMasterNote = (noteKey) => {
    let note = masterRow?.querySelector('.setting-inline-note');
    if (!noteKey) { note?.remove(); return; }
    if (!note) {
      note = document.createElement('span');
      note.className = 'setting-inline-note';
      // querySelector can return a descendant, which insertBefore rejects; insert beside the switch element itself
      const switchEl = masterRow?.querySelector('.ui-switch');
      if (switchEl && switchEl.parentElement === masterRow) switchEl.before(note);
      else masterRow?.appendChild(note);
    }
    note.dataset.i18n = noteKey;
    note.textContent = t(noteKey);
  };
  // The heading names the state in words, the same as the autosave card (card-badge)
  const llmHeading = document.getElementById('llmCardHeading');
  const llmBadge = document.createElement('span');
  llmBadge.className = 'card-badge';
  llmHeading?.insertBefore(llmBadge, llmHeading.querySelector('.card-collapse-btn'));
  const syncLlmBadge = () => {
    const on = master.value === 'on';
    llmBadge.textContent = t(on ? 'opt_toggle_on' : 'opt_toggle_off');
    llmBadge.dataset.state = on ? 'on' : 'off';
  };
  master.addEventListener('change', syncLlmBadge);
  const syncMasterLock = (state) => {
    syncLlmBadge();
    const reasonKey = llmSwitchReasonKey(readStorage(STORAGE_KEYS.LLM_PROVIDER), state.llmConfigured);
    const locked = reasonKey !== null;
    master.disabled = locked;
    masterRow?.classList.toggle('is-inactive', locked);
    syncMasterNote(llmSwitchNoteKey(reasonKey));
    if (masterReason) {
      masterReason.hidden = !locked;
      if (locked) {
        masterReason.dataset.i18n = reasonKey;
        masterReason.textContent = t(reasonKey);
      }
    }
  };
  const refresh = () => {
    const state = aiManager.getState();
    master.value = onOff(state.llm);
    embedding.value = onOff(state.embed);
    syncMasterLock(state);
    applySuggestFunctionLock();
  };
  refresh();
  window.addEventListener('app:aiStateChanged', refresh);

  master.addEventListener('change', () => {
    const wantOn = master.value === 'on';
    try {
      if (wantOn && !aiManager.getState().llmConfigured) throw new Error(t('assistant_not_configured'));
      aiManager.setLlm(wantOn, 'settings');
      if (wantOn) window.dispatchEvent(new CustomEvent('app:openLlmChat', { detail: {} }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'warning');
      refresh();
    }
  });

  embedding.addEventListener('change', () => {
    const wantOn = embedding.value === 'on';
    try {
      if (wantOn && !aiManager.getState().embedConfigured) throw new Error(t('toast_embed_not_ready'));
      aiManager.setEmbed(wantOn, 'settings');
      applySuggestFunctionLock();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'warning');
      refresh();
    }
  });
}

/** The place of the AI chat: the same value as the move button in the chat header and the right-click items. */
function bindChatPlacement() {
  const select = document.getElementById('modalChatPlacementSelect');
  if (!select) return;
  const refresh = () => { select.value = getChatPlacement(); };
  refresh();
  window.addEventListener('app:chatPlacementChanged', refresh);
  select.addEventListener('change', () => setChatPlacement(select.value));
}

function bindLogsOnStart() {
  const select = document.getElementById('modalLogsOnStartSelect');
  if (!select) return;
  select.value = settingsStore.getPreference(LOGS_PATH) ? 'closed' : 'open';
  select.addEventListener('change', () => settingsStore.updatePreference(LOGS_PATH, select.value === 'closed'));
}

function bindLogTimeFormat() {
  const select = document.getElementById('modalLogTimeFormatSelect');
  if (!select) return;
  select.value = settingsStore.getPreference(LOG_TIME_PATH) || 'h24';
  select.addEventListener('change', () => settingsStore.updatePreference(LOG_TIME_PATH, select.value));
}

function bindLogTimeZone() {
  const select = document.getElementById('modalLogTimeZoneSelect');
  if (!select) return;
  select.value = settingsStore.getPreference(LOG_TIME_ZONE_PATH) || 'local';
  select.addEventListener('change', () => settingsStore.updatePreference(LOG_TIME_ZONE_PATH, select.value));
}

function bindLogLanguage() {
  const select = document.getElementById('modalLogLanguageSelect');
  if (!select) return;
  select.value = settingsStore.getPreference(LOG_LANGUAGE_PATH) || 'en';
  select.addEventListener('change', () => settingsStore.updatePreference(LOG_LANGUAGE_PATH, select.value));
}

function bindLogSaveMode() {
  const select = document.getElementById('modalLogSaveModeSelect');
  if (!select) return;
  select.value = settingsStore.getPreference(LOG_SAVE_PATH) || 'never';
  select.addEventListener('change', () => settingsStore.updatePreference(LOG_SAVE_PATH, select.value));
}

/** Saved sessions: the list comes from the main process (names and sizes only); a session is read when chosen. */
function bindLogSessions() {
  const select = document.getElementById('modalLogSessionSelect');
  const open = document.getElementById('btnLogSessionOpen');
  const view = document.getElementById('logSessionView');
  if (!select || !open || !view) return;

  const refresh = async () => {
    const sessions = (await window.engineAPI?.listLogSessions?.()) ?? [];
    const options = sessions.map((s) => {
      const option = document.createElement('option');
      option.value = s.id;
      option.textContent = `${s.modified.replace('T', ' ').slice(0, 19)} (${Math.max(1, Math.round(s.bytes / 1024))} KB)`;
      return option;
    });
    if (options.length === 0) {
      const none = document.createElement('option');
      none.value = '';
      none.textContent = t('log_session_none');
      options.push(none);
    }
    select.replaceChildren(...options);
  };
  refresh();
  // The empty-state option is a sentence written with t(), so it is written again in the new language
  window.addEventListener('app:languageChanged', refresh);

  open.addEventListener('click', async () => {
    if (!select.value) return;
    const entries = (await window.engineAPI?.readLogSession?.(select.value)) ?? [];
    renderStoredLogs(view, entries);
    view.hidden = false;
  });
}

function bindRememberLayout() {
  const select = document.getElementById('modalRememberLayoutSelect');
  if (!select) return;
  select.value = onOff(isLayoutRemembered());
  select.addEventListener('change', () => {
    setLayoutRemembered(select.value === 'on');
    syncSettingsToBackend();
  });
}

let bound = false;

/** Copies the real editor toolbar into the settings card as a still sample: ids are removed and the copy is inert, so nothing is bound twice. */
function renderEditorToolSample() {
  const host = document.querySelector('[data-ui="set:editor-tool-sample"]');
  const source = document.querySelector('[data-ui="edt:toolbar"]');
  if (!host || !source) return;
  const left = host.scrollLeft;
  const copy = source.cloneNode(true);
  copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  copy.querySelectorAll('[style*="display: none"]').forEach((el) => el.remove());
  copy.inert = true;
  host.replaceChildren(copy);
  host.scrollLeft = left;
}

/** Keeps the still copy in step with the live toolbar (the AI switch and the save state change after the card is first drawn). One redraw per frame at most. */
function watchEditorToolSample() {
  const source = document.querySelector('[data-ui="edt:toolbar"]');
  if (!source) return;
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      renderEditorToolSample();
    });
  }).observe(source, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'aria-checked', 'style', 'disabled', 'hidden'] });
}

/** Wires the new controls once; initSettings can run again without stacking listeners. */
export function initWindowFeatureSettings() {
  if (bound) return;
  bound = true;
  renderEditorToolSample();
  watchEditorToolSample();
  window.addEventListener('app:openSettings', renderEditorToolSample);
  bindAutoSave();
  bindDraftMode();
  bindAssistants();
  bindChatPlacement();
  bindLogsOnStart();
  bindLogTimeFormat();
  bindLogTimeZone();
  bindLogLanguage();
  bindLogSaveMode();
  bindLogSessions();
  bindRememberLayout();
}
