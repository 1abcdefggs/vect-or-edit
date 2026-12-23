// The list of added dictionaries, so that they come back at the next start. Paths only: no password, no content.
// WHY a path inside the workspace or the data root is stored twice, whole and relative to its root: the relative one still
// leads to it when the drive letter of the portable version changes, the whole one when the user chooses another workspace.
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { configDir, dataRoot, isInside } from '../storageRoots';
import { getDefaultWorkspace } from '../fileSystem';
import { knowledgeSlots } from './knowledgeManager';
import { userNotesPath } from './userNotes';

export const DICTIONARY_LIST = 'dictionaries.json';

const listPath = (): string => path.join(configDir(), DICTIONARY_LIST);
// WHY one chain: two saves at once would share the temp file
let writes: Promise<void> = Promise.resolve();

type Root = 'workspace' | 'data';
type Roots = Record<Root, string | undefined>;
interface Entry {
  path: string;
  root?: Root;
  inRoot?: string;
}

// WHY the workspace first: with both under one folder it is the more exact one
const ROOTS: Root[] = ['workspace', 'data'];

async function currentRoots(): Promise<Roots> {
  return { workspace: (await getDefaultWorkspace(false)).path, data: dataRoot() };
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
      await fsPromises.writeFile(`${file}.tmp`, JSON.stringify({ version: 1, dictionaries }), 'utf-8');
      await fsPromises.rename(`${file}.tmp`, file);
    } catch (err: any) {
      console.warn(`[App] The dictionary list was not saved: ${err?.message || err}`);
    }
  });
  return writes;
}

/** At startup: one Knowledge slot for each path of the list, in order; they are loaded afterwards */
export async function restoreDictionaryList(): Promise<void> {
  let saved: any;
  try {
    saved = JSON.parse(await fsPromises.readFile(listPath(), 'utf-8'));
  } catch (err: any) {
    if (err?.code !== 'ENOENT') console.warn(`[App] The dictionary list cannot be read: ${err?.message || err}`);
    return;
  }
  if (saved?.version !== 1 || !Array.isArray(saved.dictionaries)) return;
  const roots = await currentRoots();
  saved.dictionaries.forEach((d: any, i: number) => {
    const file = fromEntry(d, roots);
    if (!file || knowledgeSlots.some((s) => s.filePath === file)) return;
    knowledgeSlots.push({ id: `slot_${Date.now()}_${i}`, name: path.basename(file), filePath: file, itemCount: 0 });
  });
}
