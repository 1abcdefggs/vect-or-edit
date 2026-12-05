import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let root = '';
vi.mock('../storageRoots', () => ({ configDir: () => path.join(root, 'config') }));

import { settingsFilePath, settingsTarget } from '../settingsFile';

const workspace = (): string => path.join(root, 'workspace');
const old = (): string => path.join(workspace(), '.settings.json');

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-file-'));
  fs.mkdirSync(workspace());
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('settings file location', () => {
  it('moves the workspace file into the app data', async () => {
    fs.writeFileSync(old(), '{"a":1}');
    expect(await settingsFilePath(workspace())).toBe(settingsTarget());
    expect(fs.readFileSync(settingsTarget(), 'utf-8')).toBe('{"a":1}');
    expect(fs.existsSync(old())).toBe(false);
  });

  it('keeps a broken old file in use', async () => {
    fs.writeFileSync(old(), '{broken');
    expect(await settingsFilePath(workspace())).toBe(old());
    expect(fs.existsSync(settingsTarget())).toBe(false);
    expect(fs.readFileSync(old(), 'utf-8')).toBe('{broken');
  });

  it('prefers the app data file and leaves the old one untouched', async () => {
    fs.mkdirSync(path.dirname(settingsTarget()));
    fs.writeFileSync(settingsTarget(), '{"new":1}');
    fs.writeFileSync(old(), '{"old":1}');
    expect(await settingsFilePath(workspace())).toBe(settingsTarget());
    expect(fs.readFileSync(old(), 'utf-8')).toBe('{"old":1}');
  });

  it('uses the app data when there is no old file', async () => {
    expect(await settingsFilePath(workspace())).toBe(settingsTarget());
    expect(fs.existsSync(settingsTarget())).toBe(false);
  });
});
