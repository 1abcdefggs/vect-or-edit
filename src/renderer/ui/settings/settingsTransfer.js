/**
 * Settings: export the settings to a file and import them on another PC.
 * The main process asks for the file (src/main/settingsTransfer.ts); this page builds and applies the snapshot.
 * API keys are not in the file: they have their own passphrase backup (apiKeyBackup.js).
 */
import { t } from '../../core/i18n.js';
import { showConfirmModal } from '../notifications/confirmModal.js';
import { showToast } from '../notifications/toastManager.js';
import { applyImportedSnapshot, buildExportSnapshot, syncSettingsToBackend } from './settingsState.js';

function errorText(code) {
  const key = { format: 'settings_transfer_error_format', read: 'settings_transfer_error_read', write: 'settings_transfer_error_write' }[code];
  return t(key || 'settings_transfer_error_unknown');
}

async function runExport() {
  const res = await window.engineAPI.exportSettings(buildExportSnapshot());
  if (res?.success) showToast(t('settings_transfer_export_done'), 'success');
  else if (!res?.canceled) showToast(errorText(res?.error), 'error');
}

/** Reads the file, asks before replacing the current settings, applies them and reloads the window. */
async function runImport() {
  const res = await window.engineAPI.importSettings();
  if (!res?.success) {
    if (!res?.canceled) showToast(errorText(res?.error), 'error');
    return;
  }
  const replace = await showConfirmModal({
    title: t('settings_transfer_import_title'),
    message: t('settings_transfer_import_confirm', { count: Object.keys(res.settings).length }),
    detail: t('settings_transfer_import_detail'),
    type: 'warning',
    confirmText: t('btn_settings_transfer_import_replace')
  });
  if (!replace) return;
  applyImportedSnapshot(res.settings);
  await syncSettingsToBackend();
  // Every part of the page reads its settings at startup, so the window starts again with the new values
  window.location.reload();
}

/** Wires the export and import buttons. In a browser preview there is no main process: the buttons stay, disabled, with the reason. */
export function initSettingsTransfer() {
  const exportBtn = document.getElementById('btnSettingsExport');
  const importBtn = document.getElementById('btnSettingsImport');
  const reason = document.getElementById('settingsTransferReason');
  if (!window.engineAPI?.exportSettings) {
    if (exportBtn) exportBtn.disabled = true;
    if (importBtn) importBtn.disabled = true;
    if (reason) reason.textContent = t('key_backup_reason_desktop');
    return;
  }
  exportBtn?.addEventListener('click', () => runExport());
  importBtn?.addEventListener('click', () => runImport());
}
