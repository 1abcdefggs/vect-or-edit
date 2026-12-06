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

const markerPath = () => path.join(paths.userData, 'config', 'data-location.json');

describe('writeDataLocation (installed)', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-write-loc-'));
    paths = {
      exe: path.join(root, 'Programs', 'VectOrEdit', 'VectOrEdit.exe'),
      userData: path.join(root, 'AppData', 'vect-or-edit'),
      documents: path.join(root, 'Documents')
    };
    vi.stubEnv('PORTABLE_EXECUTABLE_FILE', '');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('writes the marker for a folder outside the app and reads it back at the next start', async () => {
    const roots = await load();
    const chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen);
    expect(roots.writeDataLocation(chosen)).toEqual({ ok: true });
    expect(JSON.parse(fs.readFileSync(markerPath(), 'utf-8'))).toEqual({ root: chosen });
    expect(fs.existsSync(`${markerPath()}.tmp`)).toBe(false);

    // Next start: the default userData is back, the marker is read before ready and userData points at <chosen>\Data
    paths.userData = path.join(root, 'AppData', 'vect-or-edit');
    const next = await load();
    next.finishPendingDataCopy();
    expect(next.dataRoot()).toBe(path.join(chosen, 'Data'));
  });

  it('writes the uninstaller location as UTF-16LE INI with a BOM, and removes it with the marker', async () => {
    const roots = await load();
    const chosen = path.join(root, 'Chosen \u65e5\u672c\u8a9e');
    fs.mkdirSync(chosen);
    const iniPath = path.join(paths.userData, 'config', 'uninstall-location.ini');
    expect(roots.writeDataLocation(chosen)).toEqual({ ok: true });
    const bytes = fs.readFileSync(iniPath);
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]).toBe(0xfe);
    expect(bytes.subarray(2).toString('utf16le')).toBe(`[Data]\r\nRoot=${chosen}\r\n`);
    expect(fs.existsSync(`${iniPath}.tmp`)).toBe(false);
    expect(roots.writeDataLocation(null)).toEqual({ ok: true });
    expect(fs.existsSync(iniPath)).toBe(false);
  });

  it('derives the uninstaller location from an existing marker at start, and drops a stale one', async () => {
    const chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen);
    const iniPath = path.join(paths.userData, 'config', 'uninstall-location.ini');
    // A marker written before the INI existed
    fs.mkdirSync(path.dirname(markerPath()), { recursive: true });
    fs.writeFileSync(markerPath(), JSON.stringify({ root: chosen }));
    await load();
    expect(fs.readFileSync(iniPath).subarray(2).toString('utf16le')).toBe(`[Data]\r\nRoot=${chosen}\r\n`);
    // The marker is gone (reset by another path): the stale INI goes with it
    fs.rmSync(markerPath());
    await load();
    expect(fs.existsSync(iniPath)).toBe(false);
    // The copy was given up: the uninstaller is not pointed at the folder
    fs.writeFileSync(markerPath(), JSON.stringify({ root: chosen, attempts: 3 }));
    await load();
    expect(fs.existsSync(iniPath)).toBe(false);
  });

  it('keeps the folder choice when the uninstaller location file cannot be written', async () => {
    const roots = await load();
    const chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen);
    // A folder in the place of the INI makes the rename fail
    fs.mkdirSync(path.join(paths.userData, 'config', 'uninstall-location.ini'), { recursive: true });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(roots.writeDataLocation(chosen)).toEqual({ ok: true });
    expect(JSON.parse(fs.readFileSync(markerPath(), 'utf-8'))).toEqual({ root: chosen });
  });

  it('refuses a relative path, a missing folder, and a folder inside the app', async () => {
    const roots = await load();
    expect(roots.writeDataLocation('relative\\folder')).toEqual({ ok: false, problem: 'not-absolute' });
    expect(roots.writeDataLocation(path.join(root, 'missing'))).toEqual({ ok: false, problem: 'not-folder' });
    const inApp = path.join(paths.userData, 'inside');
    fs.mkdirSync(inApp, { recursive: true });
    expect(roots.writeDataLocation(inApp)).toEqual({ ok: false, problem: 'inside-app' });
    expect(fs.existsSync(markerPath())).toBe(false);
  });

  it('refuses the install folder itself', async () => {
    const roots = await load();
    const install = path.dirname(paths.exe);
    fs.mkdirSync(install, { recursive: true });
    expect(roots.writeDataLocation(install)).toEqual({ ok: false, problem: 'inside-app' });
  });

  it('removes the marker when called with null, returning to the default places', async () => {
    const roots = await load();
    const chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen);
    roots.writeDataLocation(chosen);
    expect(roots.writeDataLocation(null)).toEqual({ ok: true });
    expect(fs.existsSync(markerPath())).toBe(false);
  });

  it('keeps the old marker when the new folder cannot be written', async () => {
    const roots = await load();
    const first = path.join(root, 'First');
    fs.mkdirSync(first);
    roots.writeDataLocation(first);
    const second = path.join(root, 'Second');
    fs.mkdirSync(second);
    // A folder that cannot take a probe file refuses the new choice; the probe leaves no Data folder behind
    vi.spyOn(fs, 'mkdtempSync').mockImplementationOnce(() => {
      throw new Error('read-only');
    });
    expect(roots.writeDataLocation(second)).toEqual({ ok: false, problem: 'not-writable' });
    expect(fs.existsSync(path.join(second, 'Data'))).toBe(false);
    expect(JSON.parse(fs.readFileSync(markerPath(), 'utf-8'))).toEqual({ root: first });
  });
});
