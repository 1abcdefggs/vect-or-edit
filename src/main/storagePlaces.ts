/**
 * @api-source electron: app, shell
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
  removal: Removal;
  chosenByUser?: boolean;
}

export async function listStoragePlaces(): Promise<StoragePlace[]> {
  const ws = (await getDefaultWorkspace(false).catch(() => null))?.path ?? '';
  return (Object.entries(PLACES) as Array<[PlaceKey, PlaceDef]>).map(([key, def]) => {
    const p = def.resolve(ws);
    const place: StoragePlace = { key, path: p, exists: Boolean(p) && fs.existsSync(p), removal: def.removal };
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
