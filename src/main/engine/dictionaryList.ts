/**
 * @api-source electron: app
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-24 (app.isPackaged, app.getAppPath; same use as search/searchHost.ts)
 */
// The list of added dictionaries, so that they come back at the next start. Paths only: no password, no content.
// WHY a path inside the workspace or the data root is stored twice, whole and relative to its root: the relative one still
// leads to it when the drive letter of the portable version changes, the whole one when the user chooses another workspace.
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { configDir, dataRoot, isInside } from '../storageRoots';
import { getDefaultWorkspace } from '../fileSystem';
import { clearKnowledgeSlots, knowledgeSlots, type KnowledgeSlotExt } from './knowledgeManager';
import { userNotesPath } from './userNotes';

export const DICTIONARY_LIST = 'dictionaries.json';

const listPath = (): string => path.join(configDir(), DICTIONARY_LIST);
// WHY one chain: two saves at once would share the temp file
let writes: Promise<void> = Promise.resolve();
// The bundled dictionaries already added once. WHY remembered: one the user removed must not come back at the next start
let bundledSeen: string[] = [];

/** The dictionaries shipped with the app, one package folder each */
const bundledDir = (): string =>
  app.isPackaged ? path.join(process.resourcesPath, 'dictionaries') : path.join(app.getAppPath(), 'build-dist/dictionaries');

type Root = 'workspace' | 'data' | 'app';
type Roots = Record<Root, string | undefined>;
interface Entry {
  path: string;
  root?: Root;
  inRoot?: string;
}

// WHY the app folder first: the portable version unpacks to a new place at every start, also below a workspace or data folder
// WHY the workspace before the data: with both under one folder it is the more exact one
const ROOTS: Root[] = ['app', 'workspace', 'data'];

async function currentRoots(): Promise<Roots> {
  return { workspace: (await getDefaultWorkspace(false)).path, data: dataRoot(), app: bundledDir() };
}

function toEntry(file: string, roots: Roots): Entry {
  for (const root of ROOTS) {
    const dir = roots[root];
    if (dir && isInside(file, dir) && path.relative(dir, file) !== '') return { path: file, root, inRoot: path.relative(dir, file) };
  }
  return { path: file };
}

/** The absolute path of an entry; null when it has none */
function fromEntry(entry: any, roots: Roots): string | null {
  if (typeof entry?.path !== 'string' || !path.isAbsolute(entry.path)) return null;
  const dir = ROOTS.includes(entry.root) ? roots[entry.root as Root] : undefined;
  if (dir && typeof entry.inRoot === 'string') {
    const file = path.resolve(dir, entry.inRoot);
    // WHY the one in the root of now first: a copied portable folder uses its own dictionaries
    if (isInside(file, dir) && fs.existsSync(file)) return file;
  }
  // WHY no row: a version of the app without this dictionary is not a missing file of the user
  if (entry.root === 'app') return null;
  return entry.path;
}

/** Writes the list as it is now; called after every add, remove, import and clear */
export function saveDictionaryList(): Promise<void> {
  const notes = userNotesPath();
  // WHY taken now: the list may change before the write gets its turn
  const files = knowledgeSlots.filter((s) => s.filePath !== notes).map((s) => s.filePath);
  writes = writes.then(async () => {
    try {
      const roots = await currentRoots();
      const dictionaries = files.map((f) => toEntry(f, roots));
      const file = listPath();
      await fsPromises.mkdir(path.dirname(file), { recursive: true });
      await fsPromises.writeFile(`${file}.tmp`, JSON.stringify({ version: 1, dictionaries, ...(bundledSeen.length ? { bundled: bundledSeen } : {}) }), 'utf-8');
      await fsPromises.rename(`${file}.tmp`, file);
    } catch (err: any) {
      console.warn(`[App] The dictionary list was not saved: ${err?.message || err}`);
    }
  });
  return writes;
}

/** Adds each bundled dictionary the first time the app has it */
async function addNewBundled(): Promise<void> {
  const dir = bundledDir();
  const folders = await fsPromises.readdir(dir).catch(() => [] as string[]);
  const fresh = folders.filter((f) => !bundledSeen.includes(f) && fs.existsSync(path.join(dir, f, 'manifest.json')));
  if (!fresh.length) return;
  for (const folder of fresh) {
    const file = path.join(dir, folder);
    if (knowledgeSlots.some((s) => s.filePath === file)) continue;
    knowledgeSlots.push({ id: `slot_${Date.now()}_${folder}`, name: folder, filePath: file, itemCount: 0 });
  }
  bundledSeen = [...bundledSeen, ...fresh];
  await saveDictionaryList();
}

/** The loaded dictionaries that came with the app. WHY asked for: an import replaces the user's list, not what the app ships */
export const bundledSlots = (): KnowledgeSlotExt[] => knowledgeSlots.filter((s) => isInside(s.filePath, bundledDir()));

/** Back to the first start: only the bundled dictionaries, also those the user had removed */
export async function resetDictionaryList(): Promise<void> {
  clearKnowledgeSlots();
  bundledSeen = [];
  await saveDictionaryList();
  await addNewBundled();
}

/** At startup: one Knowledge slot for each path of the list, in order, then the new bundled ones; they are loaded afterwards */
export async function restoreDictionaryList(): Promise<void> {
  let saved: any;
  bundledSeen = [];
  try {
    saved = JSON.parse(await fsPromises.readFile(listPath(), 'utf-8'));
  } catch (err: any) {
    if (err?.code === 'ENOENT') return addNewBundled();
    // WHY nothing is added: a save would replace the list that could not be read
    console.warn(`[App] The dictionary list cannot be read: ${err?.message || err}`);
    return;
  }
  if (saved?.version !== 1 || !Array.isArray(saved.dictionaries)) return;
  if (Array.isArray(saved.bundled)) bundledSeen = saved.bundled.filter((f: unknown) => typeof f === 'string');
  const roots = await currentRoots();
  saved.dictionaries.forEach((d: any, i: number) => {
    const file = fromEntry(d, roots);
    if (!file || knowledgeSlots.some((s) => s.filePath === file)) return;
    knowledgeSlots.push({ id: `slot_${Date.now()}_${i}`, name: path.basename(file), filePath: file, itemCount: 0 });
  });
  await addNewBundled();
}
