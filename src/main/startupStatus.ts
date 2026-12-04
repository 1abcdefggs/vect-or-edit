/**
 * @api-source electron: app
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-04 (checked against the breaking-changes page; skill electron-api)
 */
/**
 * What the start screen shows: which install is running and which app folders exist.
 * Only checks that the paths exist; nothing is created or changed here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { getDefaultWorkspace } from './fileSystem';
import { configDir, secretsDir, dataDir, logDir, fontsDir, installMode, dataRoot } from './storageRoots';
import { userNotesPath } from './engine/userNotes';

export type StartupItemKey = 'app' | 'userData' | 'config' | 'secrets' | 'logs' | 'fonts' | 'data' | 'notes' | 'workspace' | 'settings';

export interface StartupItem {
  key: StartupItemKey;
  path: string;
  exists: boolean;
}

export interface StartupStatus {
  /** 'portable' for the App/Data folder layout or electron-builder's portable launcher (storageRoots.ts) */
  installMode: 'installed' | 'portable';
  items: StartupItem[];
}

const exists = (p: string): boolean => Boolean(p) && fs.existsSync(p);

export async function getStartupStatus(): Promise<StartupStatus> {
  const ws = await getDefaultWorkspace(false).catch(() => null);
  const wsPath = ws?.path ?? '';
  const entries: Array<[StartupItemKey, string]> = [
    ['app', app.getPath('exe')],
    ['userData', dataRoot()],
    ['config', configDir()],
    ['secrets', secretsDir()],
    ['logs', logDir()],
    ['fonts', fontsDir()],
    ['data', dataDir()],
    ['notes', userNotesPath()],
    ['workspace', wsPath],
    ['settings', wsPath ? path.join(wsPath, '.settings.json') : ''],
  ];
  return {
    installMode: installMode(),
    items: entries.map(([key, p]) => ({ key, path: p, exists: exists(p) })),
  };
}
