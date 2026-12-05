import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let root = '';
vi.mock('../storageRoots', () => ({
  configDir: () => path.join(root, 'config'),
  dataRoot: () => path.join(root, 'appdata'),
  isInside: (candidate: string, parent: string) => {
    const rel = path.relative(parent, candidate);
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
  },
}));

import { chosenSettingsDir, hasChosenSettingsFolder, moveSettingsFolder, resetSettingsFolder, settingsFilePath, settingsPathFor } from '../settingsFile';

const workspace = (): string => path.join(root, 'workspace');
const old = (): string => path.join(workspace(), '.settings.json');
const defaultFile = (): string => path.join(root, 'config', '.settings.json');
const pointer = (): string => path.join(root, 'config', 'settings-location.json');
const chosen = (): string => path.join(workspace(), 'settings');

const writePointer = (dir: string): void => {
  fs.mkdirSync(path.dirname(pointer()), { recursive: true });
  fs.writeFileSync(pointer(), JSON.stringify({ dir }));
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-file-'));
  fs.mkdirSync(workspace());
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('settings file location (layer 2 default)', () => {
  it('moves the workspace file into the app data', async () => {
    fs.writeFileSync(old(), '{"a":1}');
    expect(await settingsFilePath(workspace())).toBe(defaultFile());
    expect(fs.readFileSync(defaultFile(), 'utf-8')).toBe('{"a":1}');
    expect(fs.existsSync(old())).toBe(false);
  });

  it('keeps a broken old file in use', async () => {
    fs.writeFileSync(old(), '{broken');
    expect(await settingsFilePath(workspace())).toBe(old());
    expect(fs.existsSync(defaultFile())).toBe(false);
    expect(fs.readFileSync(old(), 'utf-8')).toBe('{broken');
  });

  it('prefers the app data file and leaves the old one untouched', async () => {
    fs.mkdirSync(path.dirname(defaultFile()), { recursive: true });
    fs.writeFileSync(defaultFile(), '{"new":1}');
    fs.writeFileSync(old(), '{"old":1}');
    expect(await settingsFilePath(workspace())).toBe(defaultFile());
    expect(fs.readFileSync(old(), 'utf-8')).toBe('{"old":1}');
  });

  it('uses the app data when there is no old file', async () => {
    expect(await settingsFilePath(workspace())).toBe(defaultFile());
    expect(fs.existsSync(defaultFile())).toBe(false);
  });
});

describe('chosen settings folder', () => {
  it('moves the file into a folder inside the workspace and points at it', async () => {
    fs.mkdirSync(chosen());
    fs.mkdirSync(path.dirname(defaultFile()), { recursive: true });
    fs.writeFileSync(defaultFile(), '{"a":1}');
    expect(await moveSettingsFolder(chosen(), workspace())).toEqual({ success: true, path: chosen() });
    expect(fs.readFileSync(path.join(chosen(), '.settings.json'), 'utf-8')).toBe('{"a":1}');
    expect(fs.existsSync(defaultFile())).toBe(false);
    expect(await settingsFilePath(workspace())).toBe(path.join(chosen(), '.settings.json'));
    expect(settingsPathFor(workspace())).toBe(path.join(chosen(), '.settings.json'));
  });

  it('only points at the folder when there is no file yet', async () => {
    fs.mkdirSync(chosen());
    expect(await moveSettingsFolder(chosen(), workspace())).toEqual({ success: true, path: chosen() });
    expect(fs.existsSync(path.join(chosen(), '.settings.json'))).toBe(false);
    expect(chosenSettingsDir(workspace())).toBe(chosen());
  });

  it('refuses a folder outside the workspace and moves nothing', async () => {
    const outside = path.join(root, 'elsewhere');
    fs.mkdirSync(outside);
    fs.writeFileSync(old(), '{"a":1}');
    expect(await moveSettingsFolder(outside, workspace())).toEqual({ success: false, error: 'outside-workspace' });
    expect(fs.readFileSync(old(), 'utf-8')).toBe('{"a":1}');
    expect(fs.existsSync(pointer())).toBe(false);
  });

  it('refuses a folder inside app data', async () => {
    const appData = path.join(root, 'appdata', 'inner');
    fs.mkdirSync(appData, { recursive: true });
    expect(await moveSettingsFolder(appData, root)).toEqual({ success: false, error: 'app-data' });
    expect(fs.existsSync(pointer())).toBe(false);
  });

  it('refuses a folder that already holds a settings file and leaves both files', async () => {
    fs.mkdirSync(chosen());
    fs.writeFileSync(path.join(chosen(), '.settings.json'), '{"there":1}');
    fs.mkdirSync(path.dirname(defaultFile()), { recursive: true });
    fs.writeFileSync(defaultFile(), '{"here":1}');
    expect(await moveSettingsFolder(chosen(), workspace())).toEqual({ success: false, error: 'already-has-settings' });
    expect(fs.readFileSync(path.join(chosen(), '.settings.json'), 'utf-8')).toBe('{"there":1}');
    expect(fs.readFileSync(defaultFile(), 'utf-8')).toBe('{"here":1}');
  });

  it('uses the default file when the chosen folder is missing and keeps the pointer', async () => {
    writePointer(chosen());
    expect(chosenSettingsDir(workspace())).toBeNull();
    expect(await settingsFilePath(workspace())).toBe(defaultFile());
    expect(fs.existsSync(pointer())).toBe(true);
  });

  it('ignores a pointer to a folder that is no longer inside the workspace', async () => {
    const outside = path.join(root, 'elsewhere');
    fs.mkdirSync(outside);
    writePointer(outside);
    expect(chosenSettingsDir(workspace())).toBeNull();
    expect(settingsPathFor(workspace())).toBe(defaultFile());
  });

  it('ignores a pointer with no usable folder', async () => {
    fs.mkdirSync(path.dirname(pointer()), { recursive: true });
    fs.writeFileSync(pointer(), '{broken');
    expect(chosenSettingsDir(workspace())).toBeNull();
    expect(chosenSettingsDir('')).toBeNull();
  });
});

describe('back to the default place', () => {
  it('moves the file from the chosen folder back to the app data and removes the pointer', async () => {
    fs.mkdirSync(chosen());
    fs.mkdirSync(path.dirname(defaultFile()), { recursive: true });
    fs.writeFileSync(defaultFile(), '{"a":1}');
    await moveSettingsFolder(chosen(), workspace());
    expect(hasChosenSettingsFolder()).toBe(true);
    expect(await resetSettingsFolder(workspace())).toEqual({ success: true, path: path.join(root, 'config') });
    expect(fs.readFileSync(defaultFile(), 'utf-8')).toBe('{"a":1}');
    expect(fs.existsSync(path.join(chosen(), '.settings.json'))).toBe(false);
    expect(hasChosenSettingsFolder()).toBe(false);
    expect(await settingsFilePath(workspace())).toBe(defaultFile());
  });

  it('only removes the pointer when the chosen folder has no file', async () => {
    fs.mkdirSync(chosen());
    await moveSettingsFolder(chosen(), workspace());
    expect((await resetSettingsFolder(workspace())).success).toBe(true);
    expect(hasChosenSettingsFolder()).toBe(false);
  });

  it('refuses when the app data already holds a settings file and keeps both', async () => {
    fs.mkdirSync(chosen());
    await moveSettingsFolder(chosen(), workspace());
    fs.writeFileSync(path.join(chosen(), '.settings.json'), '{"there":1}');
    fs.mkdirSync(path.dirname(defaultFile()), { recursive: true });
    fs.writeFileSync(defaultFile(), '{"here":1}');
    expect(await resetSettingsFolder(workspace())).toEqual({ success: false, error: 'already-has-settings' });
    expect(fs.readFileSync(path.join(chosen(), '.settings.json'), 'utf-8')).toBe('{"there":1}');
    expect(fs.readFileSync(defaultFile(), 'utf-8')).toBe('{"here":1}');
    expect(hasChosenSettingsFolder()).toBe(true);
  });

  it('removes a pointer to a folder that is missing, and the default file stays in use', async () => {
    writePointer(chosen());
    expect((await resetSettingsFolder(workspace())).success).toBe(true);
    expect(hasChosenSettingsFolder()).toBe(false);
  });
});
