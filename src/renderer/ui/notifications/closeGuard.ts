import { t } from '../../core/i18n.js';
import { readStorage } from '../../core/storage.js';
import { STORAGE_KEYS, DEFAULTS } from '../../core/constants.js';
import { showConfirmModal, showChoiceModalWithCheckbox } from './confirmModal.js';
import { syncSettingsToBackend } from '../settings/settingsState.js';

/**
 * One place for "are you sure?" on every × that closes something, so a stray click cannot close it.
 * The user can turn it off in Settings (System tab): the × then closes at once.
 */
export type CloseTarget = 'app' | 'tab' | 'settings' | 'update' | 'about' | 'toast' | 'slot';

export function isCloseConfirmEnabled(): boolean {
  try {
    return (readStorage(STORAGE_KEYS.CONFIRM_BEFORE_CLOSE) ?? DEFAULTS.CONFIRM_BEFORE_CLOSE) !== 'off';
  } catch {
    return true;
  }
}

/**
 * Pure rule for the clean-tab question: only an explicit 'off' (set by the "Don't show again" checkbox) skips it.
 * Unsaved tabs never reach this rule; they keep their own question.
 */
export function shouldAskBeforeCleanTabClose(storedValue: string | null): boolean {
  return storedValue !== 'off';
}

function readCleanTabCloseSetting(): string | null {
  try {
    return readStorage(STORAGE_KEYS.CONFIRM_TAB_CLOSE);
  } catch {
    return null;
  }
}

async function confirmCleanTabClose(params: Record<string, string>): Promise<boolean> {
  if (!shouldAskBeforeCleanTabClose(readCleanTabCloseSetting())) return true;
  const { id, checked } = await showChoiceModalWithCheckbox({
    title: t('close_confirm_tab', params),
    message: '',
    choices: [{ id: 'close', text: t('btn_close_confirm'), primary: true }],
    cancelText: t('btn_keep_open'),
    type: 'warning',
    checkboxLabel: t('confirm_dont_show_again'),
  });
  if (id !== 'close') return false;
  // Only a confirmed close saves the choice; "Keep open" never does
  if (checked) {
    localStorage.setItem(STORAGE_KEYS.CONFIRM_TAB_CLOSE, 'off');
    void syncSettingsToBackend();
  }
  return true;
}

/** The targets with a "Don't show again" checkbox, and the key that stores it ('off' = do not ask) */
const DONT_ASK_KEY: Partial<Record<CloseTarget, string>> = {
  settings: STORAGE_KEYS.CONFIRM_SETTINGS_CLOSE,
  app: STORAGE_KEYS.CONFIRM_APP_EXIT,
};

/** Same question as before, with the checkbox; only a confirmed close saves the choice */
async function confirmWithDontAsk(target: CloseTarget, skipKey: string, params: Record<string, string>): Promise<boolean> {
  const { id, checked } = await showChoiceModalWithCheckbox({
    urgent: target === 'app',
    title: t(`close_confirm_${target}`, params),
    message: '',
    choices: [{ id: 'close', text: t(target === 'app' ? 'menu_file_exit' : 'btn_close_confirm'), primary: true }],
    cancelText: t('btn_keep_open'),
    type: 'warning',
    checkboxLabel: t('confirm_dont_show_again'),
  });
  if (id !== 'close') return false;
  if (checked) {
    localStorage.setItem(skipKey, 'off');
    void syncSettingsToBackend();
  }
  return true;
}

/** Resolves to true when the target may be closed: the setting is off, or the user confirmed. */
export async function confirmClose(target: CloseTarget, params: Record<string, string> = {}): Promise<boolean> {
  if (!isCloseConfirmEnabled()) return true;
  if (target === 'tab') return confirmCleanTabClose(params);
  const skipKey = DONT_ASK_KEY[target];
  if (skipKey) {
    if (readStorage(skipKey) === 'off') return true;
    return confirmWithDontAsk(target, skipKey, params);
  }
  return showConfirmModal({
    urgent: target === 'app',
    // The title is the question itself; a second line would only repeat it
    title: t(`close_confirm_${target}`, params),
    message: '',
    confirmText: t(target === 'app' ? 'menu_file_exit' : 'btn_close_confirm'),
    cancelText: t('btn_keep_open'),
    type: 'warning'
  });
}
