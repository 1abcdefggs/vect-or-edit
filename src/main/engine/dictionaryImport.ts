/**
 * @api-source electron: dialog
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-05 (dialog module page; breaking changes read down to part of 23.0; skill electron-api)
 */
/**
 * Importing a dictionary: copy it into the workspace collection (default) or read it where it is.
 * A copy is a byte copy (a .venc stays encrypted) and never overwrites a file. A v3 separate-vectors dictionary takes
 * its kb_<domain>.safetensors along. A v4 package is a folder and is copied whole, as one dictionary.
 */
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { dialog, type BrowserWindow } from 'electron';
import { mainT } from '../i18n';
import { guidelinesDir, knowledgeDir } from '../storageRoots';
import { isSeparateVectorsPayload, safetensorsPathFor } from './kbSeparateVectors';

export type ImportMode = 'copy' | 'reference';

export const isImportMode = (value: unknown): value is ImportMode => value === 'copy' || value === 'reference';

/** Why a knowledge file cannot be loaded, or null when it can. `items` is empty for an unreadable file */
export function checkKnowledgeItems(file: string, items: any[], skippedNoVector: number, textOnly: boolean) {
  const noVector = {
    errorCode: 'error_slot_no_vector',
    errorParams: { file },
    error: `File "${file}" contains no vector embeddings.`
  };
  // A text-only dictionary is accepted: its entries serve text search, and it stays out of the vector index
  if (items.length > 0) return textOnly || Array.isArray(items[0].vector) ? null : noVector;
  if (skippedNoVector > 0) return noVector;
  return { errorCode: 'error_slot_empty', errorParams: { file }, error: `File "${file}" is empty or could not be loaded.` };
}

/** The reply fields for encrypted files that wait for a password; none when no file waits */
export function lockedFields(filePaths: string[], importMode: ImportMode | null) {
  if (filePaths.length === 0) return {};
  return {
    // WHY the mode on every entry: it was asked for this selection and must not be asked again per file
    locked: filePaths.map((filePath) => ({ filePath, importMode })),
    // WHY the single-file fields stay: a caller that reads only them still gets the first file
    requiresPassword: true,
    filePath: filePaths[0],
    importMode
  };
}

/** Asks how to import; null when cancelled */
export async function askImportMode(win: BrowserWindow): Promise<ImportMode | null> {
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    message: mainT('main_import_mode_message'),
    detail: mainT('main_import_mode_detail'),
    buttons: [mainT('main_import_mode_copy'), mainT('main_import_mode_reference'), mainT('common_cancel')],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  });
  return response === 0 ? 'copy' : response === 1 ? 'reference' : null;
}

async function askNameClash(win: BrowserWindow, name: string, newName: string): Promise<'rename' | 'reference' | null> {
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message: mainT('main_import_clash_message').replace('{name}', name),
    detail: mainT('main_import_clash_detail').replace('{newName}', newName),
    buttons: [mainT('main_import_clash_rename'), mainT('main_import_mode_reference'), mainT('common_cancel')],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  });
  return response === 0 ? 'rename' : response === 1 ? 'reference' : null;
}

/** A separate-vectors dictionary that cannot be copied: read the original, or null when cancelled */
async function askVectorsClash(win: BrowserWindow, name: string, vectorsName: string): Promise<'reference' | null> {
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message: mainT('main_import_vectors_message').replace('{name}', name),
    detail: mainT('main_import_vectors_detail').replace(/\{vectors\}/g, () => vectorsName),
    buttons: [mainT('main_import_mode_reference'), mainT('common_cancel')],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  });
  return response === 0 ? 'reference' : null;
}

/** Walks "name.ext", "name (2).ext", ... up to the first free name; `same` is an earlier copy with the content of the source */
async function findTarget(dir: string, name: string, source: string): Promise<{ same?: string; free: string }> {
  // A folder name keeps its dots: the number goes at its end
  const ext = fs.statSync(source).isDirectory() ? '' : path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let candidate = path.join(dir, name);
  for (let n = 2; fs.existsSync(candidate); n++) {
    if (await sameContent(source, candidate)) return { same: candidate, free: '' };
    candidate = path.join(dir, `${stem} (${n})${ext}`);
  }
  return { free: candidate };
}

async function sameContent(a: string, b: string): Promise<boolean> {
  try {
    if ((await fsPromises.stat(a)).isDirectory()) return await sameTree(a, b);
    const [x, y] = await Promise.all([fsPromises.readFile(a), fsPromises.readFile(b)]);
    return x.equals(y);
  } catch {
    return false;
  }
}

/** Same names and bytes all the way down. Compared in blocks: a package file can be hundreds of MB */
async function sameTree(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([fsPromises.lstat(a), fsPromises.lstat(b)]);
  if (x.isDirectory() && y.isDirectory()) {
    const [m, n] = await Promise.all([fsPromises.readdir(a), fsPromises.readdir(b)]);
    if (m.sort().join('/') !== n.sort().join('/')) return false;
    for (const name of m) if (!(await sameTree(path.join(a, name), path.join(b, name)))) return false;
    return true;
  }
  if (!x.isFile() || !y.isFile() || x.size !== y.size) return false;
  const [f, g] = await Promise.all([fsPromises.open(a, 'r'), fsPromises.open(b, 'r')]);
  try {
    const p = Buffer.alloc(1 << 20);
    const q = Buffer.alloc(1 << 20);
    for (let at = 0; at < x.size; at += p.length) {
      const [r, s] = await Promise.all([f.read(p, 0, p.length, at), g.read(q, 0, q.length, at)]);
      if (!p.subarray(0, r.bytesRead).equals(q.subarray(0, s.bytesRead))) return false;
    }
    return true;
  } finally {
    await Promise.all([f.close(), g.close()]);
  }
}

/** Copies the files of a folder. A link is refused: it could bring in a file from outside the package */
async function copyTree(source: string, target: string): Promise<void> {
  for (const entry of await fsPromises.readdir(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) {
      await fsPromises.mkdir(to);
      await copyTree(from, to);
    } else if (entry.isFile()) {
      await fsPromises.copyFile(from, to, fs.constants.COPYFILE_EXCL);
    } else {
      throw new Error(mainT('main_import_link_refused').replace('{name}', () => entry.name));
    }
  }
}

/** Copies a package folder into `dir`, never over an existing one; null when the user cancels at a name clash */
async function placeImportedFolder(win: BrowserWindow, source: string, dir: string, created: string[]): Promise<string | null> {
  const name = path.basename(source);
  let target = path.join(dir, name);
  // A folder that holds the collection would be copied into itself
  const inside = path.relative(source, dir);
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) throw new Error(mainT('main_import_folder_loop').replace('{name}', () => name));
  await fsPromises.mkdir(dir, { recursive: true });
  const { same, free } = await findTarget(dir, name, source);
  if (same) return same;
  if (free !== target) {
    const answer = await askNameClash(win, name, path.basename(free));
    if (answer === null) return null;
    if (answer === 'reference') return source;
    target = free;
  }
  // WHY a temporary folder first: a failed copy must not leave half a package under the real name
  const tmp = await fsPromises.mkdtemp(`${target}.tmp-`);
  try {
    await copyTree(source, tmp);
    await fsPromises.rename(tmp, target);
  } catch (err) {
    await fsPromises.rm(tmp, { recursive: true, force: true });
    throw err;
  }
  created.push(target);
  return target;
}

/**
 * The vector file that a v3 separate-vectors JSON needs next to it (the loader finds it by domain), or null for any
 * other shape, an unreadable JSON or a vector file that is not there (the dictionary then loads text-only, as before).
 */
async function separateVectorsFileOf(jsonPath: string): Promise<string | null> {
  if (!jsonPath.toLowerCase().endsWith('.json')) return null;
  try {
    const payload = JSON.parse(await fsPromises.readFile(jsonPath, 'utf-8'));
    if (!isSeparateVectorsPayload(payload)) return null;
    const st = safetensorsPathFor(jsonPath, payload);
    return st && fs.existsSync(st) ? st : null;
  } catch {
    return null;
  }
}

/**
 * True when another separate-vectors dictionary in `dir` finds its vectors under `vectorsName` (same domain): a vector
 * file copied there would be read as its vectors. A JSON with the content of `source` (an earlier copy) does not count.
 */
async function otherDictionaryUses(dir: string, vectorsName: string, source: string): Promise<boolean> {
  let names: string[];
  try {
    names = await fsPromises.readdir(dir);
  } catch {
    return false;
  }
  for (const n of names) {
    if (!n.toLowerCase().endsWith('.json')) continue;
    const file = path.join(dir, n);
    try {
      const payload = JSON.parse(await fsPromises.readFile(file, 'utf-8'));
      if (!isSeparateVectorsPayload(payload)) continue;
      const st = safetensorsPathFor(file, payload);
      if (st && path.basename(st) === vectorsName && !(await sameContent(source, file))) return true;
    } catch {
      // An unreadable JSON reads no vectors
    }
  }
  return false;
}

/**
 * The path to load for one imported file; null when the user cancels at a clash.
 * A file already at the target, or with the same content as the one there, is not copied again.
 * A v3 separate-vectors dictionary is copied with its vector file under the same name (the loader finds it by domain,
 * so it cannot be renamed). When a different file of that name is already in the collection, or another dictionary
 * there would read the copied file as its own vectors, nothing is copied and the user is asked whether to read the
 * dictionary where it is.
 */
export async function placeImportedFile(
  win: BrowserWindow,
  source: string,
  kind: 'profile' | 'knowledge',
  mode: ImportMode,
  workspace: string,
  created: string[] = []
): Promise<string | null> {
  if (mode === 'reference') return source;
  const dir = kind === 'profile' ? guidelinesDir(workspace) : knowledgeDir(workspace);
  const name = path.basename(source);
  let target = path.join(dir, name);
  if (path.relative(source, target) === '') return source;
  if (kind === 'knowledge' && fs.existsSync(source) && fs.statSync(source).isDirectory()) return placeImportedFolder(win, source, dir, created);
  const vectors = kind === 'knowledge' ? await separateVectorsFileOf(source) : null;
  const vectorsTarget = vectors ? path.join(dir, path.basename(vectors)) : null;
  const readInPlace = async (why: string): Promise<string | null> => {
    console.warn(`[App] ${name}: ${why}; not copied`);
    return (await askVectorsClash(win, name, path.basename(vectorsTarget as string))) ? source : null;
  };
  if (vectors && vectorsTarget) {
    const vectorsName = path.basename(vectorsTarget);
    if (fs.existsSync(vectorsTarget)) {
      if (!(await sameContent(vectors, vectorsTarget))) return readInPlace(`${vectorsName} in the collection differs from the one next to it`);
    } else if (await otherDictionaryUses(dir, vectorsName, source)) {
      return readInPlace(`another dictionary in the collection would read ${vectorsName} as its vectors`);
    }
  }
  // Copied when absent; an identical one already there is used as it is. False when a different one is there now.
  const placeVectors = async (): Promise<boolean> => {
    if (!vectors || !vectorsTarget) return true;
    try {
      await fsPromises.copyFile(vectors, vectorsTarget, fs.constants.COPYFILE_EXCL);
      created.push(vectorsTarget);
      return true;
    } catch (err: any) {
      if (err?.code !== 'EEXIST') throw err;
      return sameContent(vectors, vectorsTarget);
    }
  };
  await fsPromises.mkdir(dir, { recursive: true });
  const { same, free } = await findTarget(dir, name, source);
  if (same) {
    return (await placeVectors()) ? same : readInPlace(`${path.basename(vectorsTarget as string)} in the collection changed`);
  }
  if (free !== target) {
    const answer = await askNameClash(win, name, path.basename(free));
    if (answer === null) return null;
    if (answer === 'reference') return source;
    target = free;
  }
  await fsPromises.copyFile(source, target, fs.constants.COPYFILE_EXCL);
  created.push(target);
  if (!(await placeVectors())) {
    // The JSON copy just made would read the other vector file: take it back
    await fsPromises.rm(target, { force: true });
    created.splice(created.indexOf(target), 1);
    return readInPlace(`${path.basename(vectorsTarget as string)} in the collection changed while importing`);
  }
  return target;
}

export interface ImportFile {
  source: string;
  kind: 'profile' | 'knowledge';
}

/**
 * Places a whole selection: all or nothing. On a cancel (null) or a failure (thrown) the copies made by this call are
 * removed; files that were already there stay.
 */
export async function placeImportedFiles<T extends ImportFile>(
  win: BrowserWindow,
  files: T[],
  mode: ImportMode,
  workspace: string
): Promise<Array<T & { target: string }> | null> {
  const created: string[] = [];
  const placed: Array<T & { target: string }> = [];
  try {
    for (const file of files) {
      const target = await placeImportedFile(win, file.source, file.kind, mode, workspace, created);
      if (!target) break;
      placed.push({ ...file, target });
    }
  } finally {
    if (placed.length < files.length) {
      await Promise.all(created.map((p) => fsPromises.rm(p, { recursive: true, force: true }).catch((err) => console.warn('[App] Could not remove a copy:', p, err))));
    }
  }
  return placed.length < files.length ? null : placed;
}
