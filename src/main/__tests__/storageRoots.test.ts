import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let root = '';
let paths: Record<string, string> = {};
vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => paths[name],
    setPath: (name: string, value: string) => { paths[name] = value; }
  }
}));

async function load() {
  vi.resetModules();
  const roots = await import('../storageRoots');
  roots.applyStorageRoots();
  return roots;
}

function mark(dir: string, chosen: string) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'data-location.json'), JSON.stringify({ root: chosen }));
}

describe('storage roots', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-roots-'));
    paths = {
      exe: path.join(root, 'Programs', 'VectOrEdit', 'VectOrEdit.exe'),
      userData: path.join(root, 'AppData', 'vect-or-edit'),
      documents: path.join(root, 'Documents')
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('keeps the installed default places', async () => {
    const userData = paths.userData;
    const roots = await load();
    expect(roots.installMode()).toBe('installed');
    expect(roots.dataRoot()).toBe(userData);
    expect(roots.configDir()).toBe(path.join(userData, 'config'));
    expect(roots.defaultWorkspaceRoot()).toBe(path.join(paths.documents, 'voe-workspace'));
  });

  it('uses Data and Workspace beside App in a portable layout', async () => {
    const base = path.join(root, 'VectOrEdit');
    paths.exe = path.join(base, 'App', 'VectOrEdit.exe');
    fs.mkdirSync(path.join(base, 'Data'), { recursive: true });
    fs.writeFileSync(path.join(base, 'Data', 'portable.json'), '{}');
    const roots = await load();
    expect(roots.installMode()).toBe('portable');
    expect(roots.dataRoot()).toBe(path.join(base, 'Data'));
    expect(roots.defaultWorkspaceRoot()).toBe(path.join(base, 'Workspace'));
  });

  it('ignores App and Data folders without the portable marker', async () => {
    const base = path.join(root, 'VectOrEdit');
    paths.exe = path.join(base, 'App', 'VectOrEdit.exe');
    fs.mkdirSync(path.join(base, 'Data'), { recursive: true });
    const userData = paths.userData;
    const roots = await load();
    expect(roots.installMode()).toBe('installed');
    expect(roots.dataRoot()).toBe(userData);
  });

  it("reports portable for electron-builder's portable launcher", async () => {
    vi.stubEnv('PORTABLE_EXECUTABLE_FILE', path.join(root, 'VectOrEdit.exe'));
    const userData = paths.userData;
    const roots = await load();
    expect(roots.installMode()).toBe('portable');
    expect(roots.dataRoot()).toBe(userData);
  });

  it('falls back to the default places when the chosen folder cannot be written', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen);
    fs.writeFileSync(path.join(chosen, 'Data'), 'a file blocks the folder');
    const userData = paths.userData;
    mark(path.join(userData, 'config'), chosen);
    const roots = await load();
    expect(roots.dataRoot()).toBe(userData);
    expect(roots.defaultWorkspaceRoot()).toBe(path.join(paths.documents, 'voe-workspace'));
  });

  it('follows the marker of the installed version', async () => {
    const chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen);
    mark(path.join(paths.userData, 'config'), chosen);
    const roots = await load();
    expect(roots.installMode()).toBe('installed');
    // first start after the choice: the data is copied after the lock, then the chosen Data folder is used
    expect(roots.finishPendingDataCopy()).toBe('copied');
    expect(roots.dataRoot()).toBe(path.join(chosen, 'Data'));
    expect(roots.defaultWorkspaceRoot()).toBe(path.join(chosen, 'Workspace'));
  });

  it('refuses a chosen place inside the app data root', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const userData = paths.userData;
    const chosen = path.join(userData, 'inner');
    fs.mkdirSync(chosen, { recursive: true });
    mark(path.join(userData, 'config'), chosen);
    const roots = await load();
    expect(roots.dataRoot()).toBe(userData);
  });

  it('empties the temp folder and points TMP at it', async () => {
    vi.stubEnv('TMP', process.env.TMP ?? '');
    vi.stubEnv('TEMP', process.env.TEMP ?? '');
    const roots = await load();
    fs.mkdirSync(roots.tmpDir(), { recursive: true });
    fs.writeFileSync(path.join(roots.tmpDir(), 'old.txt'), 'x');
    roots.prepareTempDir();
    expect(fs.readdirSync(roots.tmpDir())).toEqual([]);
    expect(process.env.TMP).toBe(roots.tmpDir());
    expect(process.env.TEMP).toBe(roots.tmpDir());
    expect(paths.temp).toBe(roots.tmpDir());
  });
});
