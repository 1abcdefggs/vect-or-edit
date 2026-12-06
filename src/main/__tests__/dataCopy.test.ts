import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

let root = '';
let defaultData = '';
let chosen = '';
let paths: Record<string, string> = {};
let lockCalls: string[] = [];
let lockResult = true;

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => paths[name],
    setPath: (name: string, value: string) => { paths[name] = value; lockCalls.push('setPath'); },
    getVersion: () => '1.0.0',
    releaseSingleInstanceLock: () => { lockCalls.push('release'); },
    requestSingleInstanceLock: () => { lockCalls.push('request'); return lockResult; }
  },
  shell: {},
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) }
}));
vi.mock('../i18n', () => ({ mainT: () => '' }));
vi.mock('../fileSystem', () => ({ getDefaultWorkspace: async () => ({ success: true, path: '' }) }));
vi.mock('../engine/userNotes', () => ({ userNotesPath: () => '' }));
vi.mock('../settingsFile', () => ({
  settingsPathFor: () => '',
  moveSettingsFolder: async () => ({ success: true }),
  resetSettingsFolder: async () => ({ success: true }),
  hasChosenSettingsFolder: () => false
}));
vi.mock('../embeddingModelStore', () => ({ getModelFolderState: () => ({ mode: 'app', path: '' }) }));

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf-8');
};

/** A fresh start: userData is the default place again, as after a restart */
async function start() {
  paths = {
    exe: path.join(root, 'Programs', 'VectOrEdit', 'VectOrEdit.exe'),
    userData: defaultData,
    documents: path.join(root, 'Documents')
  };
  vi.resetModules();
  const roots = await import('../storageRoots');
  roots.applyStorageRoots();
  return roots;
}

describe('copy of the previous app data after the choice', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-copy-'));
    defaultData = path.join(root, 'AppData', 'vect-or-edit');
    chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen, { recursive: true });
    write(path.join(defaultData, 'Local State'), '{"os_crypt":"key"}');
    write(path.join(defaultData, 'config', 'settings.json'), '{}');
    write(path.join(defaultData, 'secrets', 'key.bin'), 'secret');
    write(path.join(defaultData, 'drafts', 'a.txt'), 'draft');
    write(path.join(defaultData, 'Local Storage', 'leveldb', 'x.log'), 'storage');
    write(path.join(defaultData, 'Cache', 'c.bin'), 'cache');
    write(path.join(defaultData, 'logs', 'l.log'), 'log');
    write(path.join(defaultData, 'Vector', 'EmbeddingModels', 'm.onnx'), 'model');
    write(path.join(defaultData, 'Vector', 'Other', 'o.txt'), 'other');
    write(path.join(defaultData, 'SingletonLock'), 'lock');
    write(path.join(defaultData, 'config', 'data-location.json'), JSON.stringify({ root: chosen }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('copies the kept data, skips caches, logs, models and the lock, then uses the new Data folder', async () => {
    const roots = await start();
    expect(roots.dataCopyOutcome()).toBe('none');
    expect(roots.finishPendingDataCopy()).toBe('copied');

    const data = path.join(chosen, 'Data');
    expect(fs.readFileSync(path.join(data, 'Local State'), 'utf-8')).toBe('{"os_crypt":"key"}');
    expect(fs.existsSync(path.join(data, 'secrets'))).toBe(false);
    expect(fs.existsSync(path.join(data, 'drafts', 'a.txt'))).toBe(true);
    expect(fs.existsSync(path.join(data, 'Local Storage', 'leveldb', 'x.log'))).toBe(true);
    expect(fs.existsSync(path.join(data, 'Vector', 'Other', 'o.txt'))).toBe(true);
    expect(fs.existsSync(path.join(data, 'Cache'))).toBe(false);
    expect(fs.existsSync(path.join(data, 'logs'))).toBe(false);
    expect(fs.existsSync(path.join(data, 'Vector', 'EmbeddingModels'))).toBe(false);
    expect(fs.existsSync(path.join(data, 'SingletonLock'))).toBe(false);
    expect(fs.existsSync(path.join(data, 'config', 'data-location.json'))).toBe(false);
    expect(fs.existsSync(path.join(data, 'config', 'uninstall-location.ini'))).toBe(false);
    expect(fs.existsSync(path.join(chosen, 'Data.tmp'))).toBe(false);

    const done = JSON.parse(fs.readFileSync(path.join(data, 'copy-done.json'), 'utf-8'));
    expect(done.files).toBe(5);
    expect(done.skippedPaths).toEqual(['secrets']);
    expect(paths.userData).toBe(data);
    expect(roots.activeDataRoot()).toBe(chosen);
    // the old data stays where it was
    expect(fs.existsSync(path.join(defaultData, 'secrets', 'key.bin'))).toBe(true);
  });

  it('tells the user to enter the API keys again only after a copy that left them behind, until a key exists', async () => {
    const fresh = await start();
    expect(fresh.apiKeysNeedReentry()).toBe(false);
    expect(fresh.finishPendingDataCopy()).toBe('copied');
    expect(fresh.apiKeysNeedReentry()).toBe(true);
    write(path.join(chosen, 'Data', 'secrets', 'new.bin'), 'entered');
    expect(fresh.apiKeysNeedReentry()).toBe(false);
  });

  it('a later start uses the copy and does not copy again', async () => {
    const first = await start();
    first.finishPendingDataCopy();

    const second = await start();
    expect(second.finishPendingDataCopy()).toBe('none');
    expect(paths.userData).toBe(path.join(chosen, 'Data'));
    expect(second.activeDataRoot()).toBe(chosen);
  });

  const markerFile = () => path.join(defaultData, 'config', 'data-location.json');
  const readMarkerJson = () => JSON.parse(fs.readFileSync(markerFile(), 'utf-8'));

  it('a failed copy removes the temporary folder and keeps the default places; one failure retries, the third stops', async () => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const roots = await start();
      const spy = vi.spyOn(fs, 'copyFileSync').mockImplementation(() => {
        throw new Error('disk full');
      });
      expect(roots.finishPendingDataCopy()).toBe('failed');
      spy.mockRestore();
      expect(fs.existsSync(path.join(chosen, 'Data'))).toBe(false);
      expect(fs.existsSync(path.join(chosen, 'Data.tmp'))).toBe(false);
      expect(paths.userData).toBe(defaultData);
      expect(roots.activeDataRoot()).toBeNull();
      expect(readMarkerJson()).toMatchObject({ root: chosen, attempts: attempt });
      expect(readMarkerJson().lastError).toContain('disk full');
      expect(fs.existsSync(`${markerFile()}.tmp`)).toBe(false);
      expect(roots.dataCopyFailures()).toEqual({ attempts: attempt, lastError: expect.stringContaining('disk full') });
    }
  });

  it('a failure below the limit is retried at the next start', async () => {
    const first = await start();
    const spy = vi.spyOn(fs, 'copyFileSync').mockImplementation(() => {
      throw new Error('disk full');
    });
    expect(first.finishPendingDataCopy()).toBe('failed');
    spy.mockRestore();
    const retry = await start();
    expect(retry.finishPendingDataCopy()).toBe('copied');
    expect(fs.existsSync(path.join(chosen, 'Data', 'copy-done.json'))).toBe(true);
  });

  it('after three failures the next start does not copy and uses the default places', async () => {
    fs.writeFileSync(markerFile(), JSON.stringify({ root: chosen, attempts: 3, lastError: 'disk full' }), 'utf-8');
    const roots = await start();
    expect(roots.finishPendingDataCopy()).toBe('none');
    expect(paths.userData).toBe(defaultData);
    expect(roots.activeDataRoot()).toBeNull();
    expect(fs.existsSync(path.join(chosen, 'Data'))).toBe(false);
    expect(roots.dataCopyFailures()).toEqual({ attempts: 3, lastError: 'disk full' });
  });

  it('choosing the folder again resets the failure count, and the copy then runs', async () => {
    fs.writeFileSync(markerFile(), JSON.stringify({ root: chosen, attempts: 3, lastError: 'disk full' }), 'utf-8');
    const stopped = await start();
    expect(stopped.writeDataLocation(chosen)).toEqual({ ok: true });
    expect(readMarkerJson()).toEqual({ root: chosen });
    const again = await start();
    expect(again.finishPendingDataCopy()).toBe('copied');
  });

  it('a hash mismatch fails the copy and leaves no temporary folder', async () => {
    const roots = await start();
    const realCopy = fs.copyFileSync;
    vi.spyOn(fs, 'copyFileSync').mockImplementation((source, target) => {
      realCopy(source, target);
      fs.appendFileSync(target, 'x');
    });
    expect(roots.finishPendingDataCopy()).toBe('failed');
    expect(fs.existsSync(path.join(chosen, 'Data.tmp'))).toBe(false);
    expect(fs.existsSync(path.join(chosen, 'Data'))).toBe(false);
    expect(readMarkerJson().lastError).toContain('differs from the source');
  });

  it('a failed rename of the temporary folder gives failed and removes it', async () => {
    const roots = await start();
    const realRename = fs.renameSync;
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (String(from).endsWith('Data.tmp')) throw new Error('rename denied');
      realRename(from, to);
    });
    expect(roots.finishPendingDataCopy()).toBe('failed');
    expect(fs.existsSync(path.join(chosen, 'Data.tmp'))).toBe(false);
    expect(fs.existsSync(path.join(chosen, 'Data'))).toBe(false);
    expect(paths.userData).toBe(defaultData);
  });

  it('skips the space check when the platform does not report free space', async () => {
    const roots = await start();
    vi.spyOn(fs, 'statfsSync').mockImplementation(() => {
      throw new Error('not supported');
    });
    expect(roots.finishPendingDataCopy()).toBe('copied');
  });

  it('records links that were not copied in copy-done.json and keeps the copy a success', async () => {
    fs.mkdirSync(path.join(root, 'elsewhere'), { recursive: true });
    fs.symlinkSync(path.join(root, 'elsewhere'), path.join(defaultData, 'Vector', 'link'), 'junction');
    const roots = await start();
    expect(roots.finishPendingDataCopy()).toBe('copied');
    const done = JSON.parse(fs.readFileSync(path.join(chosen, 'Data', 'copy-done.json'), 'utf-8'));
    expect(done.skipped).toBe(2);
    expect([...done.skippedPaths].sort()).toEqual(['secrets', path.join('Vector', 'link')].sort());
    expect(fs.existsSync(path.join(chosen, 'Data', 'Vector', 'link'))).toBe(false);
  });

  it('copies empty folders and keeps modification times', async () => {
    const old = new Date('2020-01-02T03:04:05Z');
    fs.mkdirSync(path.join(defaultData, 'Vector', 'Empty'), { recursive: true });
    fs.utimesSync(path.join(defaultData, 'Vector', 'Empty'), old, old);
    fs.utimesSync(path.join(defaultData, 'drafts', 'a.txt'), old, old);
    const roots = await start();
    expect(roots.finishPendingDataCopy()).toBe('copied');
    const data = path.join(chosen, 'Data');
    expect(fs.statSync(path.join(data, 'Vector', 'Empty')).isDirectory()).toBe(true);
    expect(Math.abs(fs.statSync(path.join(data, 'Vector', 'Empty')).mtimeMs - old.getTime())).toBeLessThan(2000);
    expect(Math.abs(fs.statSync(path.join(data, 'drafts', 'a.txt')).mtimeMs - old.getTime())).toBeLessThan(2000);
  });

  it('the streamed hash equals the one from createHash, across chunk boundaries', async () => {
    const roots = await start();
    for (const size of [0, 5, 1024 * 1024, 2.5 * 1024 * 1024]) {
      const file = path.join(root, `h${size}.bin`);
      const bytes = Buffer.alloc(size, 7);
      fs.writeFileSync(file, bytes);
      expect(roots.sha256(file)).toBe(createHash('sha256').update(bytes).digest('hex'));
    }
  });

  it('takes the single instance lock again after a copy, in the order setPath, release, request', async () => {
    const roots = await start();
    lockCalls = [];
    lockResult = true;
    expect(roots.retakeLockAfterCopy(roots.finishPendingDataCopy())).toBe(true);
    expect(lockCalls).toEqual(['setPath', 'release', 'request']);
  });

  it('asks the caller to quit when another instance already holds the new folder', async () => {
    const roots = await start();
    lockCalls = [];
    lockResult = false;
    try {
      expect(roots.retakeLockAfterCopy(roots.finishPendingDataCopy())).toBe(false);
    } finally {
      lockResult = true;
    }
  });

  it('leaves the lock alone when nothing was copied or the copy failed', async () => {
    const roots = await start();
    lockCalls = [];
    expect(roots.retakeLockAfterCopy('none')).toBe(true);
    expect(roots.retakeLockAfterCopy('failed')).toBe(true);
    expect(lockCalls).toEqual([]);
  });

  it('a chosen folder that is a link into the app data folder is refused', async () => {
    const roots = await start();
    const link = path.join(root, 'link');
    fs.symlinkSync(defaultData, link, 'junction');
    expect(roots.writeDataLocation(link)).toEqual({ ok: false, problem: 'inside-app' });
  });

  it('does nothing when no choice is made', async () => {
    fs.rmSync(path.join(defaultData, 'config', 'data-location.json'));
    const roots = await start();
    expect(roots.finishPendingDataCopy()).toBe('none');
    expect(paths.userData).toBe(defaultData);
  });
});

describe('choice in the settings page and portable version', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-copy2-'));
    defaultData = path.join(root, 'AppData', 'vect-or-edit');
    chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen, { recursive: true });
    write(path.join(defaultData, 'Local State'), '{"os_crypt":"key"}');
    write(path.join(defaultData, 'secrets', 'key.bin'), 'secret');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('choosing a folder in settings leaves no Data folder, so the next start still copies the data', async () => {
    const first = await start();
    expect(first.writeDataLocation(chosen)).toEqual({ ok: true });
    expect(fs.existsSync(path.join(chosen, 'Data'))).toBe(false);
    expect(fs.readdirSync(chosen)).toEqual([]);

    const next = await start();
    expect(next.finishPendingDataCopy()).toBe('copied');
    expect(fs.existsSync(path.join(chosen, 'Data', 'secrets'))).toBe(false);
    expect(fs.readFileSync(path.join(chosen, 'Data', 'Local State'), 'utf-8')).toBe('{"os_crypt":"key"}');
  });

  it('the portable version never copies the normal install data into its folder', async () => {
    const portableRoot = path.join(root, 'Portable');
    write(path.join(portableRoot, 'Data', 'portable.json'), '{}');
    write(path.join(portableRoot, 'Data', 'config', 'data-location.json'), JSON.stringify({ root: chosen }));
    fs.mkdirSync(path.join(portableRoot, 'App'), { recursive: true });
    const load = async () => {
      paths = {
        exe: path.join(portableRoot, 'App', 'VectOrEdit.exe'),
        userData: defaultData,
        documents: path.join(root, 'Documents')
      };
      vi.resetModules();
      const roots = await import('../storageRoots');
      roots.applyStorageRoots();
      return roots;
    };
    const roots = await load();
    expect(roots.installMode()).toBe('portable');
    expect(roots.finishPendingDataCopy()).toBe('none');
    expect(fs.existsSync(path.join(chosen, 'Data', 'secrets', 'key.bin'))).toBe(false);
  });
});

describe('copy safety: space, cleanup that cannot throw', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-copy3-'));
    defaultData = path.join(root, 'AppData', 'vect-or-edit');
    chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen, { recursive: true });
    write(path.join(defaultData, 'drafts', 'a.txt'), 'draft');
    write(path.join(defaultData, 'config', 'data-location.json'), JSON.stringify({ root: chosen }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('refuses the copy when the drive has too little free space, and leaves no temporary folder', async () => {
    const roots = await start();
    vi.spyOn(fs, 'statfsSync').mockReturnValue({ bavail: 0, bsize: 4096 } as unknown as fs.StatsFs);
    expect(roots.finishPendingDataCopy()).toBe('failed');
    expect(fs.existsSync(path.join(chosen, 'Data'))).toBe(false);
    expect(fs.existsSync(path.join(chosen, 'Data.tmp'))).toBe(false);
    expect(roots.activeDataRoot()).toBeNull();
  });

  it('a failure does not throw even when the temporary folder cannot be removed', async () => {
    const roots = await start();
    // The cleanup before the copy must run; only the removal after the failure is made to throw
    let failed = false;
    vi.spyOn(fs, 'copyFileSync').mockImplementationOnce(() => {
      failed = true;
      throw new Error('disk error');
    });
    const realRm = fs.rmSync;
    const rm = vi.spyOn(fs, 'rmSync').mockImplementation((p, o) => {
      if (failed && String(p).endsWith('.tmp')) throw new Error('locked by another program');
      return realRm(p, o);
    });
    expect(() => roots.finishPendingDataCopy()).not.toThrow();
    expect(roots.dataCopyOutcome()).toBe('failed');
    expect(rm.mock.calls.filter(([p]) => String(p).endsWith('Data.tmp')).length).toBeGreaterThanOrEqual(2);
  });
});
