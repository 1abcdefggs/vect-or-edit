/**
 * @api-source electron: app, BrowserWindow, dialog, shell
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-05 (shell module page; breaking changes read down to part of 23.0; skill electron-api)
 */
/**
 * The places the app uses, by item key: shared by the start screen tree and the settings page.
 * The renderer only names a key; paths are resolved here. Nothing is created.
 */
import fs from 'node:fs';
import path from 'node:path';
import { app, shell, dialog, BrowserWindow } from 'electron';
import { mainT } from './i18n';
import { getDefaultWorkspace } from './fileSystem';
import {
  configDir, secretsDir, dataDir, logDir, fontsDir, draftsDir, sessionsDir, tmpDir,
  embeddingModelsDir, guidelinesDir, knowledgeDir, dataRoot,
} from './storageRoots';
import { userNotesPath } from './engine/userNotes';
import { settingsPathFor, moveSettingsFolder, resetSettingsFolder, hasChosenSettingsFolder, type SettingsFolderResult } from './settingsFile';
import { getModelFolderState } from './embeddingModelStore';
import { writeDataLocation, activeDataRoot, type DataLocationProblem } from './storageRoots';

/** How an item may be removed; null: not by hand (the uninstaller removes the app) */
export type Removal = 'free' | 'closed' | 'inApp' | 'key' | null;

interface PlaceDef {
  removal: Removal;
  isFile?: boolean;
  resolve: (workspace: string) => string;
  /** True when the user chose a place for it (the settings file); shows the back-to-default action */
  chosenByUser?: () => boolean;
}

const inWorkspace = (make: (ws: string) => string) => (ws: string): string => (ws ? make(ws) : '');

const PLACES = {
  installParent: { removal: null, resolve: () => path.dirname(path.dirname(app.getPath('exe'))) },
  installDir: { removal: null, resolve: () => path.dirname(app.getPath('exe')) },
  app: { removal: null, isFile: true, resolve: () => app.getPath('exe') },
  userData: { removal: 'inApp', resolve: () => dataRoot() },
  config: { removal: 'closed', resolve: () => configDir() },
  secrets: { removal: 'key', resolve: () => secretsDir() },
  logs: { removal: 'closed', resolve: () => logDir() },
  fonts: { removal: 'closed', resolve: () => fontsDir() },
  data: { removal: 'closed', resolve: () => dataDir() },
  notes: { removal: 'closed', isFile: true, resolve: () => userNotesPath() },
  models: { removal: 'closed', resolve: () => embeddingModelsDir() },
  drafts: { removal: 'closed', resolve: () => draftsDir() },
  sessions: { removal: 'closed', resolve: () => sessionsDir() },
  tmp: { removal: 'closed', resolve: () => tmpDir() },
  workspace: { removal: 'free', resolve: (ws) => ws },
  settings: { removal: 'closed', isFile: true, resolve: (ws) => settingsPathFor(ws), chosenByUser: () => hasChosenSettingsFolder() },
  guidelines: { removal: 'free', resolve: inWorkspace((ws) => guidelinesDir(ws)) },
  knowledge: { removal: 'free', resolve: inWorkspace((ws) => knowledgeDir(ws)) },
  // Layer 3 (L3-3): only while the user has chosen a model folder of their own; the app never deletes it
  userModels: { removal: 'free', resolve: () => {
    const state = getModelFolderState();
    return state.mode === 'custom' ? state.path : '';
  } },
} satisfies Record<string, PlaceDef>;

export type PlaceKey = keyof typeof PLACES;

export interface StoragePlace {
  key: PlaceKey;
  path: string;
  exists: boolean;
  /** True when the drive of the path is not there (unplugged); the folder itself may just not be created yet */
  driveMissing: boolean;
  removal: Removal;
  /** True for a file, false for a folder: the map shows a different icon for each */
  isFile: boolean;
  chosenByUser?: boolean;
}

export async function listStoragePlaces(): Promise<StoragePlace[]> {
  const ws = (await getDefaultWorkspace(false).catch(() => null))?.path ?? '';
  return (Object.entries(PLACES) as Array<[PlaceKey, PlaceDef]>).map(([key, def]) => {
    const p = def.resolve(ws);
    const root = p ? path.parse(p).root : '';
    const place: StoragePlace = {
      key, path: p, exists: Boolean(p) && fs.existsSync(p), driveMissing: Boolean(root) && !fs.existsSync(root),
      removal: def.removal, isFile: def.isFile === true
    };
    if (def.chosenByUser) place.chosenByUser = def.chosenByUser();
    return place;
  });
}

/** The user picks the folder for the settings file (main-process dialog only; the renderer sends no path). */
export async function chooseSettingsPlace(win: BrowserWindow | null): Promise<SettingsFolderResult> {
  if (!win) return { success: false, error: 'no-window' };
  const ws = (await getDefaultWorkspace(false).catch(() => null))?.path ?? '';
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: mainT('main_dialog_settings_folder'),
    defaultPath: ws || undefined,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || filePaths.length === 0) return { success: false, canceled: true };
  return moveSettingsFolder(filePaths[0], ws);
}

export type DataRootResult = { ok: true; path?: string } | { ok: false; canceled?: boolean; problem?: DataLocationProblem };

/**
 * The folder the user picked for app data and documents, waiting for the setup to finish (or the settings change to apply).
 * undefined: no change pending; null: back to the default places; a path: that folder. Nothing is written until applied.
 */
let pendingDataRoot: string | null | undefined;

/** The user picks a folder in the main-process dialog. The renderer sends no path. Nothing is written yet. */
export async function chooseDataRootPlace(win: BrowserWindow | null): Promise<DataRootResult> {
  if (!win) return { ok: false, problem: "not-writable" };
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || filePaths.length === 0) return { ok: false, canceled: true };
  pendingDataRoot = filePaths[0];
  return { ok: true, path: filePaths[0] };
}

/** Back to the default places. Nothing is written until applied. */
export function resetDataRootPlace(): DataRootResult {
  pendingDataRoot = null;
  return { ok: true };
}

/** The data root in use, and a choice waiting to be applied (undefined: none). */
export function dataRootState(): { active: string | null; pending: string | null | undefined } {
  return { active: activeDataRoot(), pending: pendingDataRoot };
}

/** Drops a pending choice (setup cancelled). */
export function cancelDataRootPlace(): void {
  pendingDataRoot = undefined;
}

/**
 * Writes the pending choice into the marker (a change takes effect at the next start). Returns changed: false when
 * nothing was pending. A refused folder stays pending so the user can pick another or cancel.
 */
export function applyDataRootPlace(): { ok: true; changed: boolean } | { ok: false; problem: DataLocationProblem } {
  if (pendingDataRoot === undefined) return { ok: true, changed: false };
  const result = writeDataLocation(pendingDataRoot);
  if (!result.ok) return { ok: false, problem: result.problem };
  pendingDataRoot = undefined;
  return { ok: true, changed: true };
}

/** Brings the settings file back to the app data folder (the reverse of chooseSettingsPlace). */
export async function resetSettingsPlace(): Promise<SettingsFolderResult> {
  const ws = (await getDefaultWorkspace(false).catch(() => null))?.path ?? '';
  return resetSettingsFolder(ws);
}

/** Opens a folder, or shows a file selected in its folder. Anything that is not a known key is refused. */
export async function openStoragePlace(key: unknown): Promise<{ success: boolean; error?: string }> {
  const place = (await listStoragePlaces()).find((p) => p.key === key);
  if (!place) return { success: false, error: 'unknown-key' };
  if (!place.exists) return { success: false, error: 'missing' };
  const def: PlaceDef = PLACES[place.key];
  // openPath would run a file, so a file, or a file standing where a folder should be, is only shown
  if (def.isFile || !fs.statSync(place.path).isDirectory()) {
    shell.showItemInFolder(place.path);
    return { success: true };
  }
  const error = await shell.openPath(place.path);
  return error ? { success: false, error } : { success: true };
}
