import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { configDir, dataRoot, isInside } from './storageRoots';

const NAME = '.settings.json';
/** config/settings-location.json: { "dir": "<absolute folder>" }, the folder the user chose for the settings file */
const POINTER = 'settings-location.json';
const exists = (p: string): Promise<boolean> => fs.access(p).then(() => true, () => false);

export type SettingsFolderResult = { success: boolean; canceled?: boolean; error?: string; path?: string };

// Loads, saves and the folder change share one chain, so none of them can race another (or a move of the file).
let settingsChain: Promise<unknown> = Promise.resolve();

export function inSettingsChain<T>(run: () => Promise<T>): Promise<T> {
  const result = settingsChain.then(run, run);
  settingsChain = result;
  return result;
}

const defaultTarget = (): string => path.join(configDir(), NAME);

function isDirectory(p: string): boolean {
  try {
    return fsSync.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The folder the user chose for the settings file, when it can be used now: an existing folder inside the
 * workspace and outside app data. A chosen folder that is missing gives null; the pointer is kept.
 */
export function chosenSettingsDir(workspace: string): string | null {
  if (!workspace) return null;
  let dir: unknown;
  try {
    dir = JSON.parse(fsSync.readFileSync(path.join(configDir(), POINTER), 'utf-8'))?.dir;
  } catch {
    return null;
  }
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return null;
  if (!isDirectory(dir)) {
    console.warn('[Settings] The chosen settings folder is missing, the default file is used:', dir);
    return null;
  }
  if (!isInside(dir, workspace) || isInside(dir, dataRoot())) {
    console.warn('[Settings] The chosen settings folder is outside the workspace or inside app data and is ignored:', dir);
    return null;
  }
  return dir;
}

/** The settings file path without any file change, for the places list. */
export const settingsPathFor = (workspace: string): string => path.join(chosenSettingsDir(workspace) ?? configDir(), NAME);

/** The settings file to use. An old one in the workspace is copied, read back, then removed. */
export async function settingsFilePath(workspace: string): Promise<string> {
  const chosen = chosenSettingsDir(workspace);
  if (chosen) return path.join(chosen, NAME);
  const target = defaultTarget();
  const old = path.join(workspace, NAME);
  if (await exists(target) || !await exists(old)) return target;
  try {
    const data = await fs.readFile(old, 'utf-8');
    JSON.parse(data);
    await fs.mkdir(configDir(), { recursive: true });
    await fs.writeFile(`${target}.tmp`, data, 'utf-8');
    await fs.rename(`${target}.tmp`, target);
    if (await fs.readFile(target, 'utf-8') !== data) throw new Error('Copy differs');
  } catch (err) {
    console.warn('[Settings] Could not move the settings file, the old one stays in use:', err);
    await fs.rm(target, { force: true }).catch(() => {});
    return old;
  }
  await fs.rm(old, { force: true }).catch((err) => console.warn('[Settings] Old settings file left:', err));
  return target;
}

async function writePointer(dir: string | null): Promise<void> {
  const file = path.join(configDir(), POINTER);
  if (dir === null) {
    await fs.rm(file, { force: true });
    return;
  }
  await fs.mkdir(configDir(), { recursive: true });
  await fs.writeFile(`${file}.tmp`, JSON.stringify({ dir }, null, 2), 'utf-8');
  await fs.rename(`${file}.tmp`, file);
}

/** True while the pointer names a folder the user chose (it may be missing; then the default file is used). */
export const hasChosenSettingsFolder = (): boolean => fsSync.existsSync(path.join(configDir(), POINTER));

/**
 * Brings the settings file back to the app data folder and removes the pointer. Refused when the app data
 * folder already holds a settings file (its content is never overwritten).
 */
export function resetSettingsFolder(workspace: string): Promise<SettingsFolderResult> {
  return inSettingsChain(async (): Promise<SettingsFolderResult> => {
    const from = await settingsFilePath(workspace);
    const to = defaultTarget();
    if (path.resolve(from) === path.resolve(to)) {
      await writePointer(null);
      return { success: true, path: configDir() };
    }
    if (await exists(to)) return { success: false, error: 'already-has-settings' };
    const hadFile = await exists(from);
    try {
      if (hadFile) {
        const data = await fs.readFile(from, 'utf-8');
        JSON.parse(data);
        await fs.mkdir(configDir(), { recursive: true });
        await fs.writeFile(`${to}.tmp`, data, 'utf-8');
        await fs.rename(`${to}.tmp`, to);
        if (await fs.readFile(to, 'utf-8') !== data) throw new Error('Copy differs');
      }
      await writePointer(null);
    } catch (err) {
      console.warn('[Settings] Could not bring the settings file back to the app data:', err);
      await fs.rm(to, { force: true }).catch(() => {});
      return { success: false, error: 'move-failed' };
    }
    if (hadFile) await fs.rm(from, { force: true }).catch((err) => console.warn('[Settings] Settings file left in the chosen folder:', err));
    return { success: true, path: configDir() };
  });
}

/**
 * Moves the settings file into the folder the user picked, then points at it. The folder must be inside the
 * workspace and outside app data, and must not already hold a settings file (its content is never overwritten).
 */
export function moveSettingsFolder(dir: string, workspace: string): Promise<SettingsFolderResult> {
  return inSettingsChain(async (): Promise<SettingsFolderResult> => {
    if (!workspace || !isInside(dir, workspace)) return { success: false, error: 'outside-workspace' };
    if (isInside(dir, dataRoot())) return { success: false, error: 'app-data' };
    const from = await settingsFilePath(workspace);
    const to = path.join(dir, NAME);
    if (path.resolve(from) === path.resolve(to)) {
      await writePointer(dir);
      return { success: true, path: dir };
    }
    if (await exists(to)) return { success: false, error: 'already-has-settings' };
    const hadFile = await exists(from);
    try {
      if (hadFile) {
        const data = await fs.readFile(from, 'utf-8');
        JSON.parse(data);
        await fs.writeFile(`${to}.tmp`, data, 'utf-8');
        await fs.rename(`${to}.tmp`, to);
        if (await fs.readFile(to, 'utf-8') !== data) throw new Error('Copy differs');
      }
      await writePointer(dir);
    } catch (err) {
      console.warn('[Settings] Could not move the settings file to the chosen folder:', err);
      await fs.rm(to, { force: true }).catch(() => {});
      return { success: false, error: 'move-failed' };
    }
    if (hadFile) await fs.rm(from, { force: true }).catch((err) => console.warn('[Settings] Old settings file left:', err));
    return { success: true, path: dir };
  });
}
