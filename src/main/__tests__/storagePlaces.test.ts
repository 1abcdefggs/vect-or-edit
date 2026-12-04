import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.join(os.tmpdir(), `sr09-${process.pid}`);
const shell = vi.hoisted(() => ({ openPath: vi.fn(async () => ''), showItemInFolder: vi.fn() }));
vi.mock('electron', () => ({ app: { getPath: () => path.join(root, 'data') }, shell }));
vi.mock('../fileSystem', () => ({ getDefaultWorkspace: async () => ({ path: path.join(root, 'ws') }) }));
vi.mock('../engine/userNotes', () => ({ userNotesPath: () => path.join(root, 'data', 'user-notes.json') }));

import { openStoragePlace } from '../storagePlaces';

describe('openStoragePlace', () => {
  beforeEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(path.join(root, 'data', 'logs'), { recursive: true });
    vi.clearAllMocks();
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it('refuses an unknown key and a path sent as the key', async () => {
    for (const key of ['nope', root, path.join(root, 'data'), '__proto__', undefined]) {
      expect(await openStoragePlace(key)).toEqual({ success: false, error: 'unknown-key' });
    }
    expect(shell.openPath).not.toHaveBeenCalled();
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
  });

  it('opens the folder the main process resolves for the key', async () => {
    expect(await openStoragePlace('logs')).toEqual({ success: true });
    expect(shell.openPath).toHaveBeenCalledWith(path.join(root, 'data', 'logs'));
  });

  it('does not create or open a missing place', async () => {
    expect(await openStoragePlace('secrets')).toEqual({ success: false, error: 'missing' });
    expect(fs.existsSync(path.join(root, 'data', 'secrets'))).toBe(false);
  });

  it('only shows a file, never opens it', async () => {
    fs.writeFileSync(path.join(root, 'data', 'user-notes.json'), '{}');
    await openStoragePlace('notes');
    expect(shell.showItemInFolder).toHaveBeenCalled();
    expect(shell.openPath).not.toHaveBeenCalled();
  });
});
