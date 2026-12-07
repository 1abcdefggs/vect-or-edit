/**
 * Settings: back up the API keys to a passphrase-encrypted file, and restore them on another PC.
 * The main process does the dialogs and the crypto (src/main/ai/apiKeyBackup.ts); keys never reach this page.
 */
import { t } from '../../core/i18n.js';
import { API_KEY_PROVIDERS, isApiKeyConfigured, refreshApiKeyStatus } from '../../core/apiKeyStore.js';
import { showChoiceModal, showConfirmModal } from '../notifications/confirmModal.js';
import { showToast } from '../notifications/toastManager.js';
import { generatePassphrase, MIN_PASSPHRASE_LENGTH, passphraseStrength } from './passphrase.js';

const PROVIDER_NAMES = { gemini: 'Gemini', openai: 'OpenAI', claude: 'Claude' };
const names = (providers) => (providers || []).map((p) => PROVIDER_NAMES[p] || p).join(', ');

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A password field in the style of the API key fields, with a show/hide button. */
function passphraseField(placeholderKey) {
  const field = el('div', 'api-key-field');
  const icon = el('span', 'material-symbols-outlined', 'vpn_key');
  icon.setAttribute('aria-hidden', 'true');
  const input = el('input');
  input.type = 'password';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = t(placeholderKey);
  input.setAttribute('aria-label', t(placeholderKey));
  const toggle = el('button');
  toggle.type = 'button';
  toggle.title = t('tip_toggle_key_visibility');
  const toggleIcon = el('span', 'material-symbols-outlined', 'visibility_off');
  toggle.appendChild(toggleIcon);
  const setVisible = (visible) => {
    input.type = visible ? 'text' : 'password';
    toggleIcon.textContent = visible ? 'visibility' : 'visibility_off';
  };
  toggle.addEventListener('click', () => setVisible(input.type === 'vpn_key'));
  field.append(icon, input, toggle);
  return { field, input, setVisible };
}

function backupForm() {
  const root = el('div', 'key-backup-form');
  root.append(el('p', 'key-backup-warning', t('key_backup_warning')));
  const first = passphraseField('key_backup_passphrase');
  const second = passphraseField('key_backup_passphrase_again');
  const meterRow = el('div', 'key-backup-meter');
  const meter = el('div', 'key-backup-meter-bar');
  const meterFill = el('div', 'key-backup-meter-fill');
  meter.appendChild(meterFill);
  const meterText = el('span', 'key-backup-meter-text');
  const generate = el('button', 'settings-btn');
  generate.type = 'button';
  generate.title = t('tip_key_backup_generate');
  generate.append(el('span', 'material-symbols-outlined', 'auto_awesome'), el('span', '', t('btn_key_backup_generate')));
  meterRow.append(meter, meterText, generate);
  const error = el('p', 'key-backup-error');
  error.setAttribute('role', 'alert');
  root.append(first.field, second.field, meterRow, error);

  const showStrength = () => {
    const { level } = passphraseStrength(first.input.value);
    meterRow.dataset.level = level;
    meterText.textContent = t(`key_backup_strength_${level}`, { min: MIN_PASSPHRASE_LENGTH });
  };
  first.input.addEventListener('input', showStrength);
  generate.addEventListener('click', () => {
    const value = generatePassphrase();
    first.input.value = value;
    second.input.value = value;
    // A generated passphrase has to be written down, so it is shown
    first.setVisible(true);
    second.setVisible(true);
    showStrength();
    error.textContent = t('key_backup_generated_note');
  });
  showStrength();

  /** The passphrase, or null after writing why it cannot be used. */
  const check = () => {
    const value = first.input.value;
    if ([...value].length < MIN_PASSPHRASE_LENGTH) error.textContent = t('key_backup_error_short', { min: MIN_PASSPHRASE_LENGTH });
    else if (value !== second.input.value) error.textContent = t('key_backup_error_mismatch');
    else return value;
    return null;
  };
  return { root, check, focus: () => first.input.focus() };
}

function restoreForm() {
  const root = el('div', 'key-backup-form');
  root.append(el('p', 'setting-desc', t('key_restore_desc')));
  const field = passphraseField('key_backup_passphrase');
  const error = el('p', 'key-backup-error');
  error.setAttribute('role', 'alert');
  root.append(field.field, error);
  return {
    root,
    check: () => (field.input.value ? field.input.value : (error.textContent = t('key_restore_error_empty'), null)),
    setError: (text) => { error.textContent = text; },
    focus: () => field.input.focus()
  };
}

function errorText(code) {
  const key = {
    'passphrase-short': 'key_backup_error_short',
    'no-keys': 'key_backup_error_no_keys',
    format: 'key_restore_error_format',
    decrypt: 'key_restore_error_decrypt',
    read: 'key_restore_error_read',
    write: 'key_backup_error_write'
  }[code];
  return key ? t(key, { min: MIN_PASSPHRASE_LENGTH }) : t('key_backup_error_unknown');
}

/** Asks with the form until it is valid or cancelled. Returns the passphrase or null. */
async function askPassphrase(form, options) {
  for (;;) {
    queueMicrotask(form.focus);
    const answer = await showChoiceModal({ ...options, message: '', content: form.root });
    if (answer !== 'ok') return null;
    const value = form.check();
    if (value) return value;
  }
}

async function runBackup() {
  const api = window.engineAPI;
  if (!api?.backupApiKeys) return;
  const form = backupForm();
  const passphrase = await askPassphrase(form, {
    title: t('key_backup_title'),
    icon: 'lock',
    type: 'warning',
    choices: [{ id: 'ok', text: t('btn_key_backup_choose_file'), primary: true }]
  });
  if (!passphrase) return;
  const res = await api.backupApiKeys(passphrase);
  if (res?.success) showToast(t('key_backup_done', { services: names(res.providers) }), 'success');
  else if (!res?.canceled) showToast(errorText(res?.error), 'error');
}

/** Restores, warns before replacing local keys, then calls onRestored so the page shows the new state. */
async function runRestore(onRestored) {
  const api = window.engineAPI;
  if (!api?.restoreApiKeysPrepare) return;
  const form = restoreForm();
  let prepared;
  for (;;) {
    const passphrase = await askPassphrase(form, {
      title: t('key_restore_title'),
      icon: 'key',
      choices: [{ id: 'ok', text: t('btn_key_restore_choose_file'), primary: true }]
    });
    if (!passphrase) return;
    prepared = await api.restoreApiKeysPrepare(passphrase);
    if (prepared?.success || prepared?.canceled) break;
    // A wrong passphrase is the usual cause: ask again with the reason in the form
    form.setError(errorText(prepared?.error));
  }
  if (!prepared?.success) return;

  if (prepared.existing?.length) {
    const replace = await showConfirmModal({
      title: t('key_restore_replace_title'),
      message: t('key_restore_replace_confirm', { services: names(prepared.existing) }),
      detail: t('key_restore_replace_detail', { services: names(prepared.providers) }),
      type: 'warning',
      confirmText: t('btn_key_restore_replace')
    });
    if (!replace) {
      await api.restoreApiKeysCancel?.();
      return;
    }
  }
  const res = await api.restoreApiKeysCommit();
  await refreshApiKeyStatus();
  onRestored?.();
  if (!res?.success) showToast(errorText(res?.error), 'error');
  else if (res.failed?.length) showToast(t('key_restore_partial', { services: names(res.restored), failed: names(res.failed) }), 'warning');
  else showToast(t('key_restore_done', { services: names(res.restored) }), 'success');
}

/**
 * Wires the backup and restore buttons. Returns a function that updates the backup button: it works only while
 * at least one key is saved, and its reason is written beside it otherwise.
 */
export function initApiKeyBackup({ onRestored } = {}) {
  const backupBtn = document.getElementById('btnKeyBackup');
  const restoreBtn = document.getElementById('btnKeyRestore');
  const reason = document.getElementById('keyBackupReason');
  if (!window.engineAPI?.backupApiKeys) {
    // In a browser preview there is no main process: the row stays, its buttons do not
    if (backupBtn) backupBtn.disabled = true;
    if (restoreBtn) restoreBtn.disabled = true;
    if (reason) reason.textContent = t('key_backup_reason_desktop');
    return () => {};
  }
  backupBtn?.addEventListener('click', () => runBackup());
  restoreBtn?.addEventListener('click', () => runRestore(() => { update(); onRestored?.(); }));
  const update = () => {
    const any = API_KEY_PROVIDERS.some((p) => isApiKeyConfigured(p));
    if (backupBtn) backupBtn.disabled = !any;
    if (reason) reason.textContent = any ? '' : t('key_backup_reason_none');
  };
  update();
  return update;
}
