/**
 * @api-source electron: dialog
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-12 (same dialog calls as ai/apiKeyBackup.ts)
 */
// Settings export and import through a plain JSON file the user picks. The renderer builds the snapshot (it holds the
// settings) and applies an imported one; this module only asks for the file and moves the text. API keys are not in the
// snapshot: they have their own passphrase-encrypted backup.
import { dialog } from 'electron';
import fs from 'node:fs/promises';
import { getMainWindow } from './windowManager';
import { mainT } from './i18n';

export const SETTINGS_EXPORT_FILE_NAME = 'vect-settings.json';
const FORMAT = 'vect-settings';
const FORMAT_VERSION = 1;
/** Settings are a few hundred kilobytes at most; anything far larger is not a settings file. */
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const JSON_FILTER = { name: 'JSON', extensions: ['json'] };

export type SettingsTransferError = 'no-window' | 'format' | 'read' | 'write';

export type SettingsExportResult =
  | { success: true; filePath: string }
  | { success: false; canceled?: true; error?: SettingsTransferError };

export type SettingsImportResult =
  | { success: true; settings: Record<string, string> }
  | { success: false; canceled?: true; error?: SettingsTransferError };

/** True for a plain object whose values are all strings (the shape of the localStorage snapshot). */
function isStringMap(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.values(value).every(entry => typeof entry === 'string');
}

/** Asks for a target file (the OS dialog asks before replacing one) and writes the snapshot into it. */
export async function exportSettings(settings: unknown): Promise<SettingsExportResult> {
  if (!isStringMap(settings)) return { success: false, error: 'format' };
  const window = getMainWindow();
  if (!window) return { success: false, error: 'no-window' };
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: mainT('main_dialog_settings_export'),
    defaultPath: SETTINGS_EXPORT_FILE_NAME,
    filters: [JSON_FILTER]
  });
  if (canceled || !filePath) return { success: false, canceled: true };
  try {
    const file = { format: FORMAT, version: FORMAT_VERSION, settings };
    await fs.writeFile(filePath, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
    return { success: true, filePath };
  } catch {
    return { success: false, error: 'write' };
  }
}

/** Asks for a settings file and returns its snapshot. Nothing is applied here: the renderer confirms, then applies. */
export async function importSettings(): Promise<SettingsImportResult> {
  const window = getMainWindow();
  if (!window) return { success: false, error: 'no-window' };
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: mainT('main_dialog_settings_import'),
    filters: [JSON_FILTER],
    properties: ['openFile']
  });
  if (canceled || !filePaths?.[0]) return { success: false, canceled: true };

  let text: string;
  try {
    const stat = await fs.stat(filePaths[0]);
    if (stat.size > MAX_FILE_BYTES) return { success: false, error: 'format' };
    text = await fs.readFile(filePaths[0], 'utf8');
  } catch {
    return { success: false, error: 'read' };
  }
  try {
    const parsed = JSON.parse(text) as { format?: unknown; version?: unknown; settings?: unknown };
    if (parsed?.format !== FORMAT || parsed.version !== FORMAT_VERSION || !isStringMap(parsed.settings)) {
      return { success: false, error: 'format' };
    }
    return { success: true, settings: parsed.settings };
  } catch {
    return { success: false, error: 'format' };
  }
}
