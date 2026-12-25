import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let root = '';
vi.mock('electron', () => ({ app: { getPath: () => root, isPackaged: false, getAppPath: () => path.join(root, 'app') } }));
vi.mock('../engine/rustEngine', () => ({ getEngine: () => null, getVault: () => null }));
vi.mock('../search/searchHost', async () => (await import('./fakeSearchHost')).module);
vi.mock('../embeddingModelStore', () => ({ getModelFolderState: () => ({ path: 'models' }) }));
vi.mock('../storageRoots', async (original) => ({ ...(await original<object>()), configDir: () => path.join(root, 'config'), dataRoot: () => path.join(root, 'data') }));
vi.mock('../fileSystem', () => ({ getDefaultWorkspace: async () => ({ success: true, path: path.join(root, 'ws') }) }));

const { knowledgeSlots, clearKnowledgeSlots } = await import('../engine/knowledgeManager');
const { bundledSlots, resetDictionaryList, restoreDictionaryList, saveDictionaryList } = await import('../engine/dictionaryList');
const { userNotesPath } = await import('../engine/userNotes');

const file = () => path.join(root, 'config', 'dictionaries.json');
const slot = (filePath: string, extra = {}) => ({ id: filePath, name: path.basename(filePath), filePath, itemCount: 1, ...extra });

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-list-'));
  clearKnowledgeSlots();
  // WHY: a restore without a list file forgets the bundled dictionaries of the test before
  await restoreDictionaryList();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('bundled dictionaries', () => {
  const bundled = () => path.join(root, 'app', 'build-dist', 'dictionaries', 'wordnet');
  const ship = () => {
    fs.mkdirSync(bundled(), { recursive: true });
    fs.writeFileSync(path.join(bundled(), 'manifest.json'), '{}');
  };

  it('are added at the first start and stay after it', async () => {
    ship();
    await restoreDictionaryList();
    expect(knowledgeSlots.map((s) => s.filePath)).toEqual([bundled()]);
    clearKnowledgeSlots();
    await restoreDictionaryList();
    expect(knowledgeSlots.map((s) => s.filePath)).toEqual([bundled()]);
  });

  it('come after the dictionaries of an earlier version', async () => {
    ship();
    fs.mkdirSync(path.join(root, 'config'));
    const own = path.join(root, 'own.json');
    fs.writeFileSync(file(), JSON.stringify({ version: 1, dictionaries: [{ path: own }] }));
    await restoreDictionaryList();
    expect(knowledgeSlots.map((s) => s.filePath)).toEqual([own, bundled()]);
  });

  it('do not come back once removed', async () => {
    ship();
    await restoreDictionaryList();
    clearKnowledgeSlots();
    await saveDictionaryList();
    await restoreDictionaryList();
    expect(knowledgeSlots).toHaveLength(0);
  });

  it('come back after a reset of the app, alone', async () => {
    ship();
    await restoreDictionaryList();
    clearKnowledgeSlots();
    knowledgeSlots.push(slot(path.join(root, 'own.json')));
    await saveDictionaryList();
    await resetDictionaryList();
    expect(knowledgeSlots.map((s) => s.filePath)).toEqual([bundled()]);
    clearKnowledgeSlots();
    await restoreDictionaryList();
    expect(knowledgeSlots.map((s) => s.filePath)).toEqual([bundled()]);
  });

  it('are told apart from the dictionaries of the user, and saved as part of the app', async () => {
    ship();
    await restoreDictionaryList();
    knowledgeSlots.push(slot(path.join(root, 'own.json')));
    await saveDictionaryList();
    expect(bundledSlots().map((s) => s.filePath)).toEqual([bundled()]);
    // The app folder of this test lies in the data root: the row still belongs to the app
    expect(JSON.parse(fs.readFileSync(file(), 'utf8')).dictionaries[0]).toMatchObject({ root: 'app', inRoot: 'wordnet' });
  });

  it('follow the app to another folder, and leave no row when the app no longer has them', async () => {
    ship();
    await restoreDictionaryList();
    const before = root;
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-list-'));
    fs.cpSync(before, root, { recursive: true });
    clearKnowledgeSlots();
    await restoreDictionaryList();
    expect(knowledgeSlots.map((s) => s.filePath)).toEqual([bundled()]);
    fs.rmSync(before, { recursive: true, force: true });
    fs.rmSync(bundled(), { recursive: true });
    clearKnowledgeSlots();
    await restoreDictionaryList();
    expect(knowledgeSlots).toHaveLength(0);
  });
});

describe('the dictionary list file', () => {
  it('keeps the paths in list order, without passwords and without the user notes', async () => {
    knowledgeSlots.push(slot(path.join(root, 'b.venc'), { vencPassword: 'secret' }), slot(userNotesPath()), slot(path.join(root, 'a')));
    await saveDictionaryList();
    expect(JSON.parse(fs.readFileSync(file(), 'utf-8'))).toEqual({ version: 1, dictionaries: [{ path: path.join(root, 'b.venc') }, { path: path.join(root, 'a') }] });
    expect(fs.existsSync(`${file()}.tmp`)).toBe(false);
  });

  it('finds a dictionary inside the workspace or the data root again when their place changed', async () => {
    fs.mkdirSync(path.join(root, 'ws', 'k'), { recursive: true });
    fs.mkdirSync(path.join(root, 'data'));
    fs.writeFileSync(path.join(root, 'ws', 'k', 'a.json'), '[]');
    fs.writeFileSync(path.join(root, 'data', 'b.json'), '[]');
    knowledgeSlots.push(slot(path.join(root, 'ws', 'k', 'a.json')), slot(path.join(root, 'data', 'b.json')), slot(path.join(root, 'out.json')));
    await saveDictionaryList();
    expect(JSON.parse(fs.readFileSync(file(), 'utf-8')).dictionaries).toEqual([
      { path: path.join(root, 'ws', 'k', 'a.json'), root: 'workspace', inRoot: path.join('k', 'a.json') },
      { path: path.join(root, 'data', 'b.json'), root: 'data', inRoot: 'b.json' },
      { path: path.join(root, 'out.json') }
    ]);
    // The same folders under another place, as after a change of the drive letter
    const before = root;
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-list-'));
    fs.cpSync(before, root, { recursive: true });
    fs.rmSync(before, { recursive: true, force: true });
    clearKnowledgeSlots();
    await restoreDictionaryList();
    expect(knowledgeSlots.map((s) => s.filePath)).toEqual([path.join(root, 'ws', 'k', 'a.json'), path.join(root, 'data', 'b.json'), path.join(before, 'out.json')]);
  });

  it('keeps the whole path when the user chose another workspace', async () => {
    fs.mkdirSync(path.join(root, 'config'));
    const old = path.join(root, 'old-ws', 'a.json');
    fs.writeFileSync(file(), JSON.stringify({ version: 1, dictionaries: [{ path: old, root: 'workspace', inRoot: 'a.json' }] }));
    await restoreDictionaryList();
    expect(knowledgeSlots.map((s) => s.filePath)).toEqual([old]);
  });

  it('never follows a relative path out of its root, and takes no entry without a whole path', async () => {
    fs.mkdirSync(path.join(root, 'config'));
    fs.writeFileSync(path.join(root, 'x.json'), '[]');
    const whole = path.join(root, 'y.json');
    const dictionaries = [{ path: whole, root: 'workspace', inRoot: path.join('..', 'x.json') }, { path: 'z.json' }, { path: 'w.json', root: 'other' }];
    fs.writeFileSync(file(), JSON.stringify({ version: 1, dictionaries }));
    await restoreDictionaryList();
    expect(knowledgeSlots.map((s) => s.filePath)).toEqual([whole]);
  });

  it('brings the rows back in order, also those whose path is gone', async () => {
    knowledgeSlots.push(slot(path.join(root, 'gone.json')), slot(path.join(root, 'two.json')));
    await saveDictionaryList();
    clearKnowledgeSlots();
    await restoreDictionaryList();
    expect(knowledgeSlots.map((s) => s.name)).toEqual(['gone.json', 'two.json']);
    expect(new Set(knowledgeSlots.map((s) => s.id)).size).toBe(2);
  });

  it.each([['absent', null], ['broken', '{'], ['of another version', '{"version":2,"dictionaries":[]}']])('adds nothing when the file is %s', async (_name, content) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    if (content !== null) {
      fs.mkdirSync(path.join(root, 'config'));
      fs.writeFileSync(file(), content);
    }
    await restoreDictionaryList();
    expect(knowledgeSlots).toHaveLength(0);
  });
});
