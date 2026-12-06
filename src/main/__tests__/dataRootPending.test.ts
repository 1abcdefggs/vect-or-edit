import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let root = '';
let paths: Record<string, string> = {};
let pickedFolder: string | null = null;

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => paths[name],
    setPath: (name: string, value: string) => { paths[name] = value; }
  },
  shell: {},
  dialog: {
    showOpenDialog: async () => (pickedFolder
      ? { canceled: false, filePaths: [pickedFolder] }
      : { canceled: true, filePaths: [] })
  }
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

async function load() {
  vi.resetModules();
  const roots = await import('../storageRoots');
  roots.applyStorageRoots();
  const places = await import('../storagePlaces');
  return { roots, places };
}

const markerPath = () => path.join(paths.userData, 'config', 'data-location.json');

describe('data root: pick, apply, cancel', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-pending-'));
    paths = {
      exe: path.join(root, 'Programs', 'VectOrEdit', 'VectOrEdit.exe'),
      userData: path.join(root, 'AppData', 'vect-or-edit'),
      documents: path.join(root, 'Documents')
    };
    pickedFolder = null;
    vi.stubEnv('PORTABLE_EXECUTABLE_FILE', '');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('holds a picked folder without writing the marker until apply', async () => {
    const { places } = await load();
    const chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen);
    pickedFolder = chosen;

    expect(await places.chooseDataRootPlace({} as any)).toEqual({ ok: true, path: chosen });
    expect(places.dataRootState()).toEqual({ active: null, pending: chosen });
    expect(fs.existsSync(markerPath())).toBe(false);

    expect(places.applyDataRootPlace()).toEqual({ ok: true, changed: true });
    expect(JSON.parse(fs.readFileSync(markerPath(), 'utf-8'))).toEqual({ root: chosen });
    expect(places.dataRootState().pending).toBeUndefined();
  });

  it('reports a cancelled dialog and keeps nothing pending', async () => {
    const { places } = await load();
    expect(await places.chooseDataRootPlace({} as any)).toEqual({ ok: false, canceled: true });
    expect(places.dataRootState().pending).toBeUndefined();
    expect(places.applyDataRootPlace()).toEqual({ ok: true, changed: false });
  });

  it('cancel drops a held choice so nothing is written', async () => {
    const { places } = await load();
    const chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen);
    pickedFolder = chosen;
    await places.chooseDataRootPlace({} as any);
    places.cancelDataRootPlace();
    expect(places.applyDataRootPlace()).toEqual({ ok: true, changed: false });
    expect(fs.existsSync(markerPath())).toBe(false);
  });

  it('reset holds a removal that apply writes, and a refused folder stays pending', async () => {
    const { places } = await load();
    const chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen);
    pickedFolder = chosen;
    await places.chooseDataRootPlace({} as any);
    places.applyDataRootPlace();
    expect(fs.existsSync(markerPath())).toBe(true);

    places.resetDataRootPlace();
    expect(fs.existsSync(markerPath())).toBe(true); // not yet
    expect(places.applyDataRootPlace()).toEqual({ ok: true, changed: true });
    expect(fs.existsSync(markerPath())).toBe(false);

    // A folder inside the app is refused and stays pending, so the user can pick another or cancel
    const inApp = path.join(paths.userData, 'inside');
    fs.mkdirSync(inApp, { recursive: true });
    pickedFolder = inApp;
    await places.chooseDataRootPlace({} as any);
    expect(places.applyDataRootPlace()).toEqual({ ok: false, problem: 'inside-app' });
    expect(places.dataRootState().pending).toBe(inApp);
  });

  it('reports the folder in use after a restart', async () => {
    const { places } = await load();
    const chosen = path.join(root, 'Chosen');
    fs.mkdirSync(chosen);
    pickedFolder = chosen;
    await places.chooseDataRootPlace({} as any);
    places.applyDataRootPlace();

    const next = await load();
    next.roots.finishPendingDataCopy();
    expect(next.places.dataRootState()).toEqual({ active: chosen, pending: undefined });
  });
});
