/**
 * What the start screen shows: which install is running and which app folders exist.
 * Only checks that the paths exist; nothing is created or changed here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { configDir, secretsDir, dataDir, getDefaultWorkspace } from './fileSystem';
import { logDir } from './logStore';
import { fontsDir } from './userFonts';
import { userNotesPath } from './engine/userNotes';

export type StartupItemKey = 'app' | 'userData' | 'config' | 'secrets' | 'logs' | 'fonts' | 'data' | 'notes' | 'workspace' | 'settings';

export interface StartupItem {
  key: StartupItemKey;
  path: string;
  exists: boolean;
}

export interface StartupStatus {
  /** 'portable' when electron-builder's portable launcher started the app, otherwise 'installed' */
  installMode: 'installed' | 'portable';
  items: StartupItem[];
}

const exists = (p: string): boolean => Boolean(p) && fs.existsSync(p);

export async function getStartupStatus(): Promise<StartupStatus> {
  const installMode = process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'installed';
  const ws = await getDefaultWorkspace(false).catch(() => null);
  const wsPath = ws?.path ?? '';
  const entries: Array<[StartupItemKey, string]> = [
    ['app', app.getPath('exe')],
    ['userData', app.getPath('userData')],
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
    installMode,
    items: entries.map(([key, p]) => ({ key, path: p, exists: exists(p) })),
  };
}
