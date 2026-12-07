/**
 * @api-source electron: dialog
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-07 (dialog row verified by code + breaking-changes page; skill electron-api)
 */
// API key backup and restore through a passphrase-encrypted file (design option 3, 2026-12-07).
// Keys never reach the renderer: backup reads them here from safeStorage, restore holds them here until the user confirms.
import { dialog } from 'electron';
import fs from 'node:fs/promises';
import { getMainWindow } from '../windowManager';
import { mainT } from '../i18n';
import { API_KEY_PROVIDERS, isApiKeyProvider, loadStoredApiKey, saveApiKey, type ApiKeyProvider } from './aiServices';
import {
  BACKUP_FILE_NAME, BackupFormatError, decryptKeyBundle, encryptKeyBundle, isPassphraseLongEnough, type KeyBundle
} from './apiKeyBackupFormat';

/** Error codes the renderer turns into text. */
export type KeyBackupError = 'passphrase-short' | 'no-keys' | 'no-window' | 'format' | 'decrypt' | 'read' | 'write' | 'no-pending';

export type KeyBackupResult =
  | { success: true; filePath: string; providers: ApiKeyProvider[] }
  | { success: false; canceled?: true; error?: KeyBackupError };

export type KeyRestorePrepareResult =
  | { success: true; providers: ApiKeyProvider[]; existing: ApiKeyProvider[] }
  | { success: false; canceled?: true; error?: KeyBackupError };

export type KeyRestoreCommitResult =
  | { success: true; restored: ApiKeyProvider[]; failed: ApiKeyProvider[] }
  | { success: false; error: KeyBackupError };

/** A backup file is a few hundred bytes; anything far larger is not one. */
const MAX_FILE_BYTES = 64 * 1024;
/** Decrypted keys wait this long for the user's answer, then are dropped. */
const PENDING_TTL_MS = 5 * 60 * 1000;
const JSON_FILTER = { name: 'JSON', extensions: ['json'] };

let pending: { keys: Partial<Record<ApiKeyProvider, string>>; timer: ReturnType<typeof setTimeout> } | null = null;

function dropPending(): void {
  if (pending) clearTimeout(pending.timer);
  pending = null;
}

async function storedKeys(): Promise<Partial<Record<ApiKeyProvider, string>>> {
  const keys: Partial<Record<ApiKeyProvider, string>> = {};
  for (const provider of API_KEY_PROVIDERS) {
    const value = await loadStoredApiKey(provider);
    if (value) keys[provider] = value;
  }
  return keys;
}

/** Asks for a target file (the OS dialog asks before replacing one) and writes every stored key into it. */
export async function backupApiKeys(passphrase: unknown): Promise<KeyBackupResult> {
  if (!isPassphraseLongEnough(passphrase)) return { success: false, error: 'passphrase-short' };
  const keys = await storedKeys();
  const providers = Object.keys(keys) as ApiKeyProvider[];
  if (providers.length === 0) return { success: false, error: 'no-keys' };

  const window = getMainWindow();
  if (!window) return { success: false, error: 'no-window' };
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: mainT('main_dialog_key_backup'),
    defaultPath: BACKUP_FILE_NAME,
    filters: [JSON_FILTER]
  });
  if (canceled || !filePath) return { success: false, canceled: true };

  try {
    const file = await encryptKeyBundle(keys as KeyBundle, passphrase);
    await fs.writeFile(filePath, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
    return { success: true, filePath, providers };
  } catch {
    return { success: false, error: 'write' };
  }
}

/**
 * Asks for a backup file and decrypts it. Nothing is written yet: the keys wait in this process for
 * restoreApiKeysCommit, so the renderer can warn first when `existing` lists keys that would be replaced.
 */
export async function restoreApiKeysPrepare(passphrase: unknown): Promise<KeyRestorePrepareResult> {
  dropPending();
  if (typeof passphrase !== 'string' || !passphrase) return { success: false, error: 'decrypt' };
  const window = getMainWindow();
  if (!window) return { success: false, error: 'no-window' };
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: mainT('main_dialog_key_restore'),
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

  let bundle: KeyBundle;
  try {
    bundle = await decryptKeyBundle(text, passphrase);
  } catch (error) {
    return { success: false, error: error instanceof BackupFormatError ? error.code : 'format' };
  }

  const keys: Partial<Record<ApiKeyProvider, string>> = {};
  for (const [name, value] of Object.entries(bundle)) {
    if (isApiKeyProvider(name)) keys[name] = value;
  }
  const providers = API_KEY_PROVIDERS.filter(provider => keys[provider]);
  if (providers.length === 0) return { success: false, error: 'no-keys' };

  const local = await storedKeys();
  const existing = providers.filter(provider => local[provider]);
  pending = { keys, timer: setTimeout(dropPending, PENDING_TTL_MS) };
  return { success: true, providers, existing };
}

/** Writes the keys from the last prepare into the local secure storage, replacing keys of the same provider. */
export async function restoreApiKeysCommit(): Promise<KeyRestoreCommitResult> {
  if (!pending) return { success: false, error: 'no-pending' };
  const { keys } = pending;
  dropPending();
  const restored: ApiKeyProvider[] = [];
  const failed: ApiKeyProvider[] = [];
  for (const provider of API_KEY_PROVIDERS) {
    const value = keys[provider];
    if (!value) continue;
    const res = await saveApiKey(provider, value);
    (res.success ? restored : failed).push(provider);
  }
  return { success: true, restored, failed };
}

export function restoreApiKeysCancel(): void {
  dropPending();
}
