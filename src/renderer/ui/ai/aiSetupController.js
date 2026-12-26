/**
 * First-run setup (aiSetupModal.html): language and theme, save location, AI.
 * Shown during startup while the editor loads. Every field starts at its default, so "Next" all the way through
 * is a valid setup; language and theme apply at once, the rest is applied when the user finishes.
 * The step bar (stepTabs.js) and the switches (toggleSwitch.js) are shared parts; this file only decides what they show.
 */
import { STORAGE_KEYS, DEFAULTS } from '../../core/constants.js';
import appLogoUrl from '../../assets/icon.png';
import { readStorage, writeStorage } from '../../core/storage.js';
import { showToast } from '../notifications/toastManager.js';
import { applyI18n, currentLang, t } from '../../core/i18n';
import { applyColorMode, applyLanguageSetting, applyThemeSetting, getStoredThemeSetting, getThemeList, refreshColorModeControls } from '../settings/settingsFacade.js';
import { getColorMode, getCustomToneDefaults } from '../../editor/core/themeLoader.js';
import { renderThemeCards as drawThemeCards } from '../components/themeCards.js';
import { applyEditorCanvasTone } from '../../editor/editorManager.js';
import { AUTO_SAVE_DELAY_RANGE_MS, getAutoSaveDelayMs, isIdleAutoSaveEnabled, isNewlineAutoSaveEnabled, setAutoSaveDelayMs, setTriggers, updateAutoSaveUI } from '../../editor/ui/autoSaveManager.js';
import { syncSettingsToBackend } from '../settings/settingsState.js';
import { saveApiKey } from '../../core/apiKeyStore.js';
import { bindSaveLocationControls, getSaveLocation } from '../settings/saveLocation.js';
import { getActiveModelId, getDownloadedModelIds, modelChoiceSettled } from '../../search/embeddingModels.js';
import { loadingEmbeddingModel, readyEmbeddingModel } from '../../search/searchLocalAi.js';
import { aiManager } from '../../core/aiStateManager.js';
import { createStepTabs } from '../components/stepTabs.js';
import { fillVersionBadges } from '../layout/topBarRenderer.js';
import { bindToggleSwitch } from '../components/toggleSwitch.js';
import { renderInfoTips } from '../components/infoTip.js';
import { applyFormatToUnsavedTabs, getDefaultDocumentFormat } from '../../editor/tabs/tabState.js';
import { renderSaveLocationTree } from '../../core/startupTree';
import { bindDataRootChoice } from './dataRootChoice.js';

// Dictionary keys of the step names, in order; they name the tabs and the Back / Next buttons
const STEP_KEYS = ['setup_step_appearance', 'setup_step_workspace', 'setup_step_ai'];
const TOTAL_STEPS = STEP_KEYS.length;
// The model an install without a stored choice gets (the others are English-only or much larger); Settings still lists them all
const SETUP_MODEL = DEFAULTS.LOCAL_EMBEDDING_MODEL;

let setupCompleteCallback = null;
let isBound = false;
let currentStep = 1;
let editorReady = false;
// Set once finishSetup starts (it awaits the key save), so a second click on the last button does nothing
let isFinishing = false;
// Language, theme and appearance as they were when setup opened; cancel puts them back (see cancelSetup)
let openingChoices = null;
const readyQueue = [];

let stepTabs = null;
let autoSaveIdleSwitch = null;
let autoSaveNewlineSwitch = null;
// One switch for both triggers: on while either is on; the two stay folded away until the user opens them
let autoSaveAllSwitch = null;

/** The master switch shows ON while at least one trigger is on. */
function syncAutoSaveAllSwitch() {
  autoSaveAllSwitch?.sync(Boolean(autoSaveIdleSwitch?.isChecked() || autoSaveNewlineSwitch?.isChecked()));
}

/** The typed pause in seconds, kept to the allowed range and to half seconds; null when the field is not a number. */
function readDelaySeconds() {
  const raw = $('setupAutoSaveDelay')?.value.trim();
  const seconds = Number(raw);
  if (!raw || !Number.isFinite(seconds)) return null;
  const min = AUTO_SAVE_DELAY_RANGE_MS.min / 1000;
  const max = AUTO_SAVE_DELAY_RANGE_MS.max / 1000;
  return Math.min(max, Math.max(min, Math.round(seconds * 2) / 2));
}
let saveLocation = null;

const $ = (id) => document.getElementById(id);
const stepName = (n) => t(STEP_KEYS[n - 1]);

export function initAiSetup(onComplete) {
  setupCompleteCallback = onComplete;
  bindSetup();
}

/**
 * The embedding model is installed when the user confirms it at the moment of use (see aiToolbarController).
 * WHY apart from initAiSetup: the question also comes on starts where the setup is done. Call once per start
 */
export function listenForModelInstall() {
  window.addEventListener('app:requestEmbedModelInstall', () => queueLocalModelInstall());
}

export function showAiSetupModal() {
  const overlay = $('aiSetupModalOverlay');
  if (!overlay) return;
  isFinishing = false;
  // The page HTML cannot name the bundled file (its name carries a hash in a build), so the logo URL comes from the import
  overlay.querySelectorAll('img[data-app-logo]').forEach((img) => { img.src = appLogoUrl; });
  openingChoices = { lang: currentLang, theme: getStoredThemeSetting(), mode: getColorMode(), workspace: null };
  // The save folder held when setup opened (null in the browser build, where there is no folder).
  // The main process keeps its own copy of the saved choice, so cancel restores that and nothing from the renderer.
  getSaveLocation().then((location) => { if (openingChoices) openingChoices.workspace = location; });
  window.engineAPI?.snapshotDefaultWorkspace?.();
  // The header shows only its brand while setup runs (see header.css)
  document.documentElement.classList.add('setup-active');
  bindSetup();
  applyI18n();
  renderTips();
  // WHY on every opening: the model can have been switched since the controls were bound
  renderModelId();
  const langRadio = document.querySelector(`input[name="setup_lang"][value="${currentLang}"]`);
  if (langRadio) langRadio.checked = true;
  refreshColorModeControls();
  renderThemeCards();
  autoSaveIdleSwitch?.set(isIdleAutoSaveEnabled());
  autoSaveNewlineSwitch?.set(isNewlineAutoSaveEnabled());
  syncAutoSaveAllSwitch();
  const delayInput = $('setupAutoSaveDelay');
  if (delayInput) {
    delayInput.max = String(AUTO_SAVE_DELAY_RANGE_MS.max / 1000);
    delayInput.value = String(getAutoSaveDelayMs() / 1000);
  }
  saveLocation?.refresh();
  showInstallPath();

  currentStep = 1;
  renderStep();
  renderLoadStatus();
  fillVersionBadges();
  // The folder name can be changed only in the desktop app (window.engineAPI); the web build shows the location alone
  if (!window.engineAPI) {
    for (const id of ['setupFolderName', 'setupFolderNameHint']) {
      const el = $(id);
      const target = id === 'setupFolderName' ? el?.closest('.first-run-name-box') : el;
      if (target) target.style.display = 'none';
    }
  }
  overlay.style.display = 'flex';
  $('btnSetupNext')?.focus();
}

/** Called by the startup flow once the editor and settings have loaded. */
export function markSetupEditorReady() {
  editorReady = true;
  renderLoadStatus();
  readyQueue.splice(0).forEach((fn) => fn());
}

function whenEditorReady(fn) {
  if (editorReady) fn();
  else readyQueue.push(fn);
}

function bindSetup() {
  if (isBound || !$('aiSetupModalOverlay')) return;
  isBound = true;

  stepTabs = createStepTabs($('setupStepTabs'), {
    label: t('setup_step_label_nav'),
    onGo: (n) => goToStep(n)
  });

  // The appearance switch; the header button and the settings select stay in step through refreshColorModeControls
  document.querySelectorAll('input[name="setup_mode"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (radio.checked) applyColorMode(radio.value);
    });
  });
  document.querySelectorAll('input[name="setup_lang"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (radio.checked) applyLanguageSetting(radio.value);
    });
  });
  // Texts set from code follow the language; data-i18n texts are redrawn by applyI18n.
  window.addEventListener('app:languageChanged', () => {
    renderThemeCards();
    renderStep();
    renderLoadStatus();
    renderTips();
  });
  // The cards follow a theme chosen somewhere else (header, settings) and redraw their samples on every applied
  // theme, since a mode change (or the OS, in system mode) swaps the face they show
  window.addEventListener('app:themeApplied', renderThemeCards);
  // The pressed card follows the stored theme. app:themeApplied fires before the choice is stored (inside loadTheme),
  // so the pressed state is refreshed again once app:themeChanged, which comes after the store, has fired
  window.addEventListener('app:themeChanged', updateThemeCardState);

  saveLocation = bindSaveLocationControls({
    pathEl: $('setupSaveLocation'),
    changeBtn: $('btnSetupChangeLocation'),
    resetBtn: $('btnSetupResetLocation'),
    nameInput: $('setupFolderName'),
    nameHintEl: $('setupFolderNameHint'),
    idleHintKey: 'setup_folder_name_commit_hint',
    browserTextKey: 'setup_save_location_browser'
  });
  void bindSetupDataRoot();
  // The whole frame is the field: a click anywhere in it starts typing, so the pencil does not look like a separate button
  $('setupFolderName')?.closest('.first-run-name-box')?.addEventListener('click', () => $('setupFolderName').focus());

  // Both triggers start on: a pause saves, and so does each new line
  autoSaveIdleSwitch = bindToggleSwitch($('toggleSetupAutoSaveIdle'), { checked: true, onChange: syncAutoSaveAllSwitch });
  autoSaveNewlineSwitch = bindToggleSwitch($('toggleSetupAutoSaveNewline'), { checked: true, onChange: syncAutoSaveAllSwitch });
  autoSaveAllSwitch = bindToggleSwitch($('toggleSetupAutoSaveAll'), {
    checked: true,
    onChange: (on) => {
      autoSaveIdleSwitch.set(on);
      autoSaveNewlineSwitch.set(on);
    }
  });
  $('btnSetupAutoSaveDetails')?.addEventListener('click', (e) => {
    const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
    e.currentTarget.setAttribute('aria-expanded', String(open));
    $('setupAutoSaveDetails').hidden = !open;
  });
  // The pause is typed in seconds; it snaps to the allowed range and half-second steps when the user leaves the field
  $('setupAutoSaveDelay')?.addEventListener('change', () => {
    const input = $('setupAutoSaveDelay');
    const seconds = readDelaySeconds();
    input.classList.toggle('is-invalid', seconds === null);
    if (seconds !== null) input.value = String(seconds);
  });

  renderModelId();
  // WHY again: the choice can change once the downloaded models are listed
  void modelChoiceSettled.then(renderModelId);

  const providerSelect = $('aiSetupCloudProvider');
  const inputKey = $('aiSetupCloudKey');
  const syncKeyField = () => {
    if (!inputKey) return;
    const locked = !providerSelect?.value;
    inputKey.disabled = locked;
    // The hint explains the lock; the attribute is swapped too so a language change redraws the right text
    const key = locked ? 'ai_setup_api_key_placeholder_locked' : 'ai_setup_api_key_placeholder';
    inputKey.setAttribute('data-i18n-placeholder', key);
    inputKey.placeholder = t(key);
  };
  providerSelect?.addEventListener('change', syncKeyField);
  syncKeyField();

  const btnToggleKey = $('btnToggleAiSetupKeyVisibility');
  btnToggleKey?.addEventListener('click', () => {
    const isPass = inputKey.type === 'password';
    inputKey.type = isPass ? 'text' : 'password';
    const icon = btnToggleKey.querySelector('.material-symbols-outlined');
    if (icon) icon.textContent = isPass ? 'visibility' : 'visibility_off';
  });

  $('btnSetupCancel')?.addEventListener('click', cancelSetup);
  $('btnSetupBack')?.addEventListener('click', () => goToStep(currentStep - 1));
  $('btnSetupNext')?.addEventListener('click', () => {
    if (currentStep < TOTAL_STEPS) goToStep(currentStep + 1);
    else finishSetup();
  });
}

/**
 * Moves to another step. Leaving the save step first applies the folder name, because a name with a problem
 * must not be left behind unnoticed: the field gets the focus and the user stays on the step.
 */
async function goToStep(n) {
  const target = Math.min(Math.max(n, 1), TOTAL_STEPS);
  if (target === currentStep || isFinishing) return;
  // The save folder name is checked and applied only when moving forward, so Back always works
  if (currentStep === 2 && target > currentStep && saveLocation && !(await saveLocation.commit())) {
    saveLocation.focusName();
    return;
  }
  currentStep = target;
  renderStep();
}

function renderStep() {
  if (currentStep === 2) {
    const tree = $('setupSaveTree');
    if (tree) void renderSaveLocationTree(tree);
  }
  document.querySelectorAll('[data-setup-step]').forEach((el) => {
    el.hidden = Number(el.getAttribute('data-setup-step')) !== currentStep;
  });
  stepTabs?.render({ steps: STEP_KEYS.map((_, i) => stepName(i + 1)), current: currentStep });
  $('setupStepTabs')?.setAttribute('aria-label', t('setup_step_label_nav'));

  const btnBack = $('btnSetupBack');
  if (btnBack) {
    btnBack.hidden = currentStep === 1;
    // The buttons say where they lead, so the next action is clear without reading the tabs
    if (currentStep > 1) {
      $('btnSetupBackCaption').textContent = t('setup_btn_back_caption');
      $('btnSetupBackLabel').textContent = stepName(currentStep - 1);
    }
  }
  if (currentStep < TOTAL_STEPS) {
    $('btnSetupNextCaption').textContent = t('setup_btn_next_caption');
    $('btnSetupNextLabel').textContent = stepName(currentStep + 1);
  } else {
    // The last button has no caption: it finishes the setup
    $('btnSetupNextCaption').textContent = '';
    $('btnSetupNextLabel').textContent = t('setup_btn_finish');
    $('btnSetupNext').disabled = false;
  }
  if (currentStep < TOTAL_STEPS) $('btnSetupNext').disabled = false;
  const dialog = document.querySelector('.first-run-dialog');
  if (dialog) dialog.setAttribute('aria-description', t('setup_step_label', { current: currentStep, total: TOTAL_STEPS }));
}


/** The (i) icons beside the headings; their text follows the language. */
function renderTips() {
  renderInfoTips($('aiSetupModalOverlay'), t, t('setup_info_label'));
}

/** The status line shows only while the editor is still loading; once it is ready the line disappears. */
function renderLoadStatus() {
  const el = $('setupLoadStatus');
  if (el) el.textContent = editorReady ? '' : t('setup_loading');
}

export function renderModelId() {
  const el = $('setupInstallModelId');
  if (!el) return;
  // WHY the active one: that is the model an install fetches; the note beside it describes the default only
  const model = getActiveModelId();
  el.textContent = model;
  const note = el.nextElementSibling;
  if (note) note.style.display = model === SETUP_MODEL ? '' : 'none';
}

/** Shows where the model ends up: the model folder (main/embeddingModelStore.ts; the browser build has none). */
async function showInstallPath() {
  const el = $('setupInstallPath');
  if (!el) return;
  try {
    el.textContent = (await window.engineAPI?.getModelFolder?.())?.path || t('setup_ai_fact_place_browser');
  } catch {
    el.textContent = t('setup_ai_fact_place_browser');
  }
}


// --- Theme cards: drawn by ui/components/themeCards.js; this file keeps the custom colours and the clicks ----------

function customColors() {
  return {
    bg: readStorage(STORAGE_KEYS.CUSTOM_EDITOR_BG) || getCustomToneDefaults().bg,
    fg: readStorage(STORAGE_KEYS.CUSTOM_EDITOR_FG) || getCustomToneDefaults().fg,
  };
}

/** The custom card's sample: the chosen canvas with its text color on every line. */
function customSamplePreview() {
  const { bg, fg } = customColors();
  return { background: bg, lineNumber: fg, keyword: fg, foreground: fg, string: fg };
}

function isCustomToneOn() {
  return readStorage(STORAGE_KEYS.EDITOR_BG_TONE) === 'custom';
}

/** Keeps the editor tone selects of the settings in step with the setup cards. */
function setToneSelects(tone) {
  ['modalEditorBgSelect', 'quickEditorToneSelect'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = tone;
  });
}

async function selectCustomTone() {
  const { bg, fg } = customColors();
  localStorage.setItem(STORAGE_KEYS.CUSTOM_EDITOR_BG, bg);
  localStorage.setItem(STORAGE_KEYS.CUSTOM_EDITOR_FG, fg);
  localStorage.setItem(STORAGE_KEYS.EDITOR_BG_TONE, 'custom');
  setToneSelects('custom');
  await applyEditorCanvasTone('custom', bg, fg);
  syncSettingsToBackend();
  updateThemeCardState();
}

async function selectThemeCard(name) {
  if (isCustomToneOn()) {
    localStorage.setItem(STORAGE_KEYS.EDITOR_BG_TONE, 'default');
    setToneSelects('default');
    await applyEditorCanvasTone('default');
  }
  await applyThemeSetting(name);
}

let setupThemeGrid = null;

/** The setup cards are drawn by the shared part; the settings page uses the same cards. */
function renderThemeCards() {
  const grid = $('setupThemeCards');
  if (!grid) return;
  setupThemeGrid = drawThemeCards(grid, {
    themes: getThemeList(),
    current: getStoredThemeSetting,
    isCustomOn: isCustomToneOn,
    customSample: customSamplePreview,
    onPickTheme: selectThemeCard,
    onPickCustom: selectCustomTone,
  });
}

/** Exactly one card is pressed: the custom card while its canvas is on, otherwise the chosen theme or auto. */
function updateThemeCardState() {
  setupThemeGrid?.refresh();
}

// --- Finishing ----------------------------------------------------------------------------------------------------

/** Stores the typed key encrypted in the main process. */
async function saveCloudKey() {
  const provider = $('aiSetupCloudProvider')?.value;
  const rawApiKey = $('aiSetupCloudKey')?.value?.trim() || '';
  if (!provider || !rawApiKey) return;
  const res = await saveApiKey(provider, rawApiKey);
  if (!res.success) {
    showToast(res.error || t('setup_key_failed'), 'error');
    return;
  }
  localStorage.setItem(STORAGE_KEYS.LLM_PROVIDER, provider);
  $('aiSetupCloudKey').value = '';
}

// WHY: a second yes while the model is on its way would report it twice
let isInstalling = false;

/** Installs the chosen local model in the background; progress shows in the log panel and the AI LED. */
async function queueLocalModelInstall() {
  if (isInstalling) return;
  isInstalling = true;
  // WHY first: which model this install stays on is known only once the downloaded models are listed
  await modelChoiceSettled;
  // WHY the active one: a stored choice is the user's; the default is installed only where nothing is stored
  const model = getActiveModelId();
  localStorage.setItem(STORAGE_KEYS.LOCAL_EMBEDDING_MODEL, model);
  localStorage.setItem(STORAGE_KEYS.EMBEDDING_SOURCE, 'local');

  const onProgress = (e) => {
    const status = e.detail?.status;
    if (status === 'ready' || status === 'done') {
      isInstalling = false;
      window.removeEventListener('app:aiModelProgress', onProgress);
      // The user chose the download in setup, so EMBED turns on by itself once the model is ready
      aiManager.setConfigured({ embed: true });
      aiManager.setEmbed(true, 'config');
    } else if (status === 'error') {
      // Asking again after a failure tries again
      isInstalling = false;
      window.removeEventListener('app:aiModelProgress', onProgress);
      showToast(t('setup_ai_failed'), 'error');
    }
  };
  window.addEventListener('app:aiModelProgress', onProgress);

  // A model cached by an earlier run is only loaded, not downloaded again; the message says so
  const isCached = getDownloadedModelIds().has(model);
  whenEditorReady(() => {
    // WHY: it became ready while the question was open, so no further report would come
    if (readyEmbeddingModel() === model) {
      onProgress({ detail: { status: 'ready' } });
      return;
    }
    // WHY only when not cached: "already installed" reports no running work
    showToast(t(isCached ? 'setup_ai_cached' : 'setup_ai_queued', { model: model.split('/').pop() }), 'info', null, { inProgress: !isCached });
    // WHY: a load already under way reports to this install too; a second request would announce the model twice
    if (loadingEmbeddingModel() !== model) window.dispatchEvent(new CustomEvent('app:requestLocalAiInit', { detail: { model } }));
  });
}

/**
 * Quits the app without storing the setup choices. Steps 1-2 apply language, theme, appearance and the save folder as they
 * are chosen, so cancel puts back the values held when setup opened. AI_SETUP_COMPLETED stays unset, so the setup opens again on
 * the next start. window:close skips the close confirmation on purpose: the user already chose to leave the setup.
 */
async function cancelSetup() {
  if (isFinishing) return;
  isFinishing = true;
  try {
    await restoreOpeningChoices();
  } catch (err) {
    console.warn('[Setup] Could not restore the choices from when setup opened:', err);
  }
  await dataRootChoice?.cancel();
  window.engineAPI?.closeWindow?.();
}

/** The step 2 choice of app data and documents (SR-08). Portable shows only the folder button. */
let dataRootChoice = null;
async function bindSetupDataRoot() {
  const status = await window.engineAPI?.getStartupStatus?.().catch(() => null);
  dataRootChoice = bindDataRootChoice({
    api: window.engineAPI,
    installMode: status?.installMode === 'portable' ? 'portable' : 'installed',
    switchEl: $('toggleSetupDataRoot'),
    chooseBtn: $('btnSetupDataRootChoose'),
    pathEl: $('setupDataRootPath'),
    restartEl: $('setupDataRootRestart')
  });
}

/**
 * Puts back the language, theme, appearance and save folder that were held when setup opened. Only changed values are
 * applied. The folder comes back as a location only: a name changed in step 2 is part of that location and returns with it.
 */
async function restoreOpeningChoices() {
  const opening = openingChoices;
  if (!opening) return;
  if (currentLang !== opening.lang) await applyLanguageSetting(opening.lang);
  if (getColorMode() !== opening.mode) await applyColorMode(opening.mode);
  if (getStoredThemeSetting() !== opening.theme) await applyThemeSetting(opening.theme);
  const before = opening.workspace;
  const now = await getSaveLocation();
  if (before && now && (now.path !== before.path || now.isBuiltIn !== before.isBuiltIn)) {
    await window.engineAPI?.restoreDefaultWorkspace?.();
  }
}

/** Stores the saving and AI choices and closes the setup. Reached only from the last step's button. */
async function finishSetup() {
  if (isFinishing) return;
  isFinishing = true;

  // New documents start in the chosen format; documents that were never saved (the welcome one) follow it now
  const format = getDefaultDocumentFormat();
  try {
    writeStorage(STORAGE_KEYS.DOCUMENT_FORMAT, format);
  } catch (err) {
    // Setup stays open so the user can press finish again; it is not marked complete
    console.error('[Setup] Could not save the document format:', err);
    isFinishing = false;
    return;
  }
  applyFormatToUnsavedTabs(format);

  setTriggers({
    idle: autoSaveIdleSwitch ? autoSaveIdleSwitch.isChecked() : true,
    newline: autoSaveNewlineSwitch ? autoSaveNewlineSwitch.isChecked() : true
  });
  const delaySeconds = readDelaySeconds();
  if (delaySeconds !== null) setAutoSaveDelayMs(delaySeconds * 1000);
  updateAutoSaveUI();
  // The data folder choice is written only now; a refused folder keeps setup open so the user can pick another
  const dataRoot = await dataRootChoice?.apply();
  if (dataRoot && !dataRoot.ok) {
    showToast(t('save_location_failed'), 'error');
    isFinishing = false;
    return;
  }
  try {
    await saveCloudKey();
  } catch (err) {
    console.warn('[Setup] Could not store the API key:', err);
  }
  try {
    writeStorage(STORAGE_KEYS.AI_SETUP_COMPLETED, 'true');
  } catch (err) {
    // Not marked complete: the setup would show again on the next start, so keep it open for another try.
    // The model install is started only after this write, so a retry cannot start it twice.
    console.error('[Setup] Could not mark the setup as completed:', err);
    isFinishing = false;
    return;
  }
  syncSettingsToBackend();

  const overlay = $('aiSetupModalOverlay');
  if (overlay) overlay.style.display = 'none';
  document.documentElement.classList.remove('setup-active');
  const callback = setupCompleteCallback;
  setupCompleteCallback = null;
  if (callback) callback();

  window.dispatchEvent(new Event('app:settingsChanged'));
}
