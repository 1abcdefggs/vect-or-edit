/**
 * @api-source electron: app, dialog
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-05 (no new API; breaking changes read 45.0 to 2.0; skill electron-api)
 */
/**
 * Embedding model files as plain files in the Hugging Face layout (ADR-13, redesign section 6 option B).
 * Default place: <layer 2>/Vector/EmbeddingModels. The user may choose a folder of their own (layer 3, L3-3):
 * never inside the layer 2 root or the install folder; the app writes there and never deletes it.
 *
 * The worker in the renderer reaches these files only through the IPC relay (channels models:*). Every call names a
 * Transformers.js cache key, never a path: the key is parsed again here (shared/modelFileKey.ts) and the resolved path
 * must stay inside the chosen root. Writes go to a temp file in the same folder and are renamed when complete.
 */
import { app, dialog } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { configDir, dataRoot, embeddingModelsDir } from './storageRoots';
import { getMainWindow } from './windowManager';
import { mainT } from './i18n';
import { isModelId, isModelFileSegment, parseModelFileKey, REQUIRED_MODEL_FILES } from '../shared/modelFileKey';

const SETTINGS_FILE = 'embedding-models.json';
/** Written into a model's folder when the app fetched (or adopted) it; models without it count only when the user allows */
export const FETCHED_MARKER = '.vectoredit-fetched';
const PART_SUFFIX = '.vect-part';
const MAX_CHUNK = 32 * 1024 * 1024;
const MAX_FILE = 4 * 1024 * 1024 * 1024;
const MAX_OPEN_WRITES = 8;
/** A write with no part for this long is dropped (the page reloaded or the worker stopped mid-download) */
const WRITE_IDLE_MS = 5 * 60 * 1000;

export type FolderProblem = 'not-absolute' | 'missing' | 'inside-app-data' | 'inside-app';

export interface ModelFolderState {
  mode: 'app' | 'custom';
  /** the folder models are read from and written to now */
  path: string;
  /** the default folder in app data */
  appPath: string;
  exists: boolean;
  /** custom folder only: also list models the user placed there */
  listUserPlaced: boolean;
  problem?: FolderProblem;
}

interface Settings {
  folder: string | null;
  listUserPlaced: boolean;
}

const caseFold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p);

function realOrResolved(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

export function isInsideFolder(candidate: string, parent: string): boolean {
  const rel = path.relative(caseFold(parent), caseFold(candidate));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/**
 * Why a folder cannot be the user model folder, or null when it can. forbidden: the layer 2 root and the install folder.
 * Neither may be inside the chosen folder either (a drive root, the home folder, a portable root): model ids name
 * sub-folders, so a key could otherwise reach the app's own files. Links are resolved first, so a link is judged by its target.
 */
export function checkModelFolder(candidate: unknown, forbidden: { appData: string; install: string }): FolderProblem | null {
  if (typeof candidate !== 'string' || !path.isAbsolute(candidate)) return 'not-absolute';
  let stat: fs.Stats;
  try {
    stat = fs.statSync(candidate);
  } catch {
    return 'missing';
  }
  if (!stat.isDirectory()) return 'missing';
  const real = realOrResolved(candidate);
  const appData = realOrResolved(forbidden.appData);
  const install = realOrResolved(forbidden.install);
  if (isInsideFolder(real, appData) || isInsideFolder(appData, real)) return 'inside-app-data';
  if (isInsideFolder(real, install) || isInsideFolder(install, real)) return 'inside-app';
  return null;
}

const forbiddenFolders = () => ({ appData: dataRoot(), install: path.dirname(app.getPath('exe')) });
const settingsPath = (): string => path.join(configDir(), SETTINGS_FILE);

function readSettings(): Settings {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf-8'));
    return {
      folder: typeof raw?.folder === 'string' ? raw.folder : null,
      listUserPlaced: raw?.listUserPlaced === true
    };
  } catch {
    return { folder: null, listUserPlaced: false };
  }
}

async function writeSettings(settings: Settings): Promise<void> {
  await fsp.mkdir(configDir(), { recursive: true });
  const tmp = `${settingsPath()}.${randomUUID()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(settings, null, 2), 'utf-8');
  await fsp.rename(tmp, settingsPath());
}

export function getModelFolderState(): ModelFolderState {
  const settings = readSettings();
  const appPath = embeddingModelsDir();
  if (!settings.folder) {
    return { mode: 'app', path: appPath, appPath, exists: fs.existsSync(appPath), listUserPlaced: false };
  }
  const problem = checkModelFolder(settings.folder, forbiddenFolders());
  return {
    mode: 'custom', path: settings.folder, appPath, exists: problem !== 'missing',
    listUserPlaced: settings.listUserPlaced, ...(problem ? { problem } : {})
  };
}

/**
 * The root for reads and writes. The default folder is created on demand; a custom folder that is missing or no longer
 * allowed gives null (no silent fallback: the user chose where hundreds of MB go).
 */
function usableRoot(): string | null {
  const state = getModelFolderState();
  if (state.mode === 'app') return state.path;
  return state.problem ? null : state.path;
}

/**
 * True when a path, with every link resolved, is inside the root (with its links resolved). The path itself may not exist
 * yet: its deepest existing ancestor is checked, so a junction or link below the root cannot lead outside it.
 */
function staysInside(target: string, root: string): boolean {
  let probe = target;
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) return false;
    probe = parent;
  }
  // The root (or a folder above it) is the deepest existing one: nothing below the root exists, so no link can be there
  if (isInsideFolder(path.resolve(root), probe)) return true;
  return isInsideFolder(realOrResolved(probe), realOrResolved(root));
}

function resolveKey(key: unknown, root: string): { modelId: string; file: string } | null {
  const parsed = parseModelFileKey(key);
  if (!parsed) return null;
  const file = path.resolve(root, ...parsed.segments);
  const lexical = isInsideFolder(file, path.resolve(root)) && file !== path.resolve(root);
  return lexical && staysInside(file, root) ? { modelId: parsed.modelId, file } : null;
}

/** Size of the model file a key names, or null when it is not in the model folder */
export async function modelFileSize(key: unknown): Promise<number | null> {
  const root = usableRoot();
  const target = root ? resolveKey(key, root) : null;
  if (!target) return null;
  try {
    const stat = await fsp.stat(target.file);
    return stat.isFile() ? stat.size : null;
  } catch {
    return null;
  }
}

/** One part of a model file (the worker reads large files in parts) */
export async function readModelFileChunk(key: unknown, offset: unknown, length: unknown): Promise<Uint8Array | null> {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length)) return null;
  const start = offset as number;
  const size = length as number;
  if (start < 0 || size <= 0 || size > MAX_CHUNK) return null;
  const root = usableRoot();
  const target = root ? resolveKey(key, root) : null;
  if (!target) return null;
  let handle: fsp.FileHandle | null = null;
  try {
    handle = await fsp.open(target.file, 'r');
    const buffer = Buffer.alloc(size);
    const { bytesRead } = await handle.read(buffer, 0, size, start);
    return bytesRead === size ? buffer : buffer.subarray(0, bytesRead);
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

interface OpenWrite {
  handle: fsp.FileHandle;
  part: string;
  file: string;
  modelDir: string;
  written: number;
  lastUsed: number;
}

const openWrites = new Map<string, OpenWrite>();
/** Temp files being created or written now; the start-up cleanup never removes these */
const livePartFiles = new Set<string>();

async function discard(write: OpenWrite): Promise<void> {
  await write.handle.close().catch(() => {});
  await fsp.rm(write.part, { force: true }).catch(() => {});
  livePartFiles.delete(write.part);
}

async function dropIdleWrites(now: number): Promise<void> {
  for (const [id, write] of openWrites) {
    if (now - write.lastUsed < WRITE_IDLE_MS) continue;
    openWrites.delete(id);
    await discard(write);
  }
}

/** Starts writing the file a key names. Returns a write id, or null when the key or the folder is refused. */
export async function beginModelFileWrite(key: unknown, now = Date.now()): Promise<string | null> {
  await dropIdleWrites(now);
  if (openWrites.size >= MAX_OPEN_WRITES) return null;
  const root = usableRoot();
  const target = root ? resolveKey(key, root) : null;
  if (!root || !target) return null;
  try {
    await fsp.mkdir(path.dirname(target.file), { recursive: true });
    // Checked again now that the folders exist: a link created meanwhile must not lead outside the root
    if (!staysInside(path.dirname(target.file), root)) return null;
    const part = `${target.file}.${randomUUID()}${PART_SUFFIX}`;
    livePartFiles.add(part);
    let handle: fsp.FileHandle;
    try {
      handle = await fsp.open(part, 'wx');
    } catch (err) {
      livePartFiles.delete(part);
      throw err;
    }
    const id = randomUUID();
    const modelDir = path.resolve(root, ...target.modelId.split('/'));
    openWrites.set(id, { handle, part, file: target.file, modelDir, written: 0, lastUsed: now });
    return id;
  } catch {
    return null;
  }
}

export async function writeModelFileChunk(id: unknown, chunk: unknown): Promise<boolean> {
  const write = typeof id === 'string' ? openWrites.get(id) : undefined;
  if (!write) return false;
  if (!(chunk instanceof Uint8Array) || chunk.byteLength > MAX_CHUNK || write.written + chunk.byteLength > MAX_FILE) {
    openWrites.delete(id as string);
    await discard(write);
    return false;
  }
  try {
    await write.handle.write(chunk);
    write.written += chunk.byteLength;
    write.lastUsed = Date.now();
    return true;
  } catch {
    openWrites.delete(id as string);
    await discard(write);
    return false;
  }
}

/** ok: rename the temp file into place and mark the model as fetched by the app. Not ok: remove the temp file. */
export async function endModelFileWrite(id: unknown, ok: unknown): Promise<boolean> {
  const write = typeof id === 'string' ? openWrites.get(id) : undefined;
  if (!write) return false;
  openWrites.delete(id as string);
  if (ok !== true) {
    await discard(write);
    return false;
  }
  try {
    await write.handle.close();
    await fsp.rename(write.part, write.file);
    await fsp.writeFile(path.join(write.modelDir, FETCHED_MARKER), '', { flag: 'a' });
    return true;
  } catch {
    await fsp.rm(write.part, { force: true }).catch(() => {});
    return false;
  } finally {
    livePartFiles.delete(write.part);
  }
}

/**
 * Marks a model the app has just loaded as fetched, so it is listed even when its files were already there
 * (placed by the user): loading it was the user's choice, and overwriting their files is never an option.
 */
export async function markModelFetched(modelId: unknown): Promise<boolean> {
  const root = usableRoot();
  if (!root || !isModelId(modelId)) return false;
  const dir = path.resolve(root, ...modelId.split('/'));
  if (!isInsideFolder(dir, path.resolve(root)) || !staysInside(dir, root) || !fs.existsSync(path.join(dir, 'config.json'))) return false;
  try {
    await fsp.writeFile(path.join(dir, FETCHED_MARKER), '', { flag: 'a' });
    return true;
  } catch {
    return false;
  }
}

async function subdirs(dir: string): Promise<string[]> {
  try {
    return (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

async function hasModelFiles(dir: string): Promise<boolean> {
  for (const file of REQUIRED_MODEL_FILES) {
    if (!(await exists(path.join(dir, ...file.split('/'))))) return false;
  }
  return true;
}

/**
 * Ids of the models in the model folder that hold every file the worker loads (REQUIRED_MODEL_FILES). In a custom folder a model
 * counts only when the app fetched it, unless the user allowed models they placed there.
 */
export async function listModelIds(): Promise<string[]> {
  const state = getModelFolderState();
  const root = usableRoot();
  if (!root) return [];
  const needMarker = state.mode === 'custom' && !state.listUserPlaced;
  const ids: string[] = [];
  for (const owner of await subdirs(root)) {
    for (const model of await subdirs(path.join(root, owner))) {
      const id = `${owner}/${model}`;
      const dir = path.join(root, owner, model);
      if (!isModelId(id) || !staysInside(dir, root) || !(await hasModelFiles(dir))) continue;
      if (needMarker && !(await exists(path.join(dir, FETCHED_MARKER)))) continue;
      ids.push(id);
    }
  }
  return ids.sort();
}

/**
 * Removes temp files left by a write that never ended (app closed mid-download). Only files of our own naming, only
 * where a model file can be (<owner>/<model>/ and up to two folders below), and never one that is being written now.
 */
export async function removeStaleModelParts(): Promise<void> {
  const roots = [embeddingModelsDir(), usableRoot()].filter((r): r is string => Boolean(r));
  const walk = async (dir: string, depth: number): Promise<void> => {
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      // depth 0: owners, 1: models, 2 and 3: folders of a model's files (MAX_FILE_DEPTH in shared/modelFileKey.ts)
      if (entry.isDirectory() && depth < 4 && isModelFileSegment(entry.name)) await walk(full, depth + 1);
      else if (entry.isFile() && depth >= 2 && entry.name.endsWith(PART_SUFFIX) && !livePartFiles.has(full)) {
        await fsp.rm(full, { force: true }).catch(() => {});
      }
    }
  };
  for (const root of new Set(roots)) await walk(root, 0);
}

/** Opens a folder picker and makes the chosen folder the model folder. A refused folder leaves the setting as it was. */
export async function chooseModelFolder(): Promise<ModelFolderState & { canceled?: boolean; refused?: FolderProblem }> {
  const window = getMainWindow();
  if (!window) return { ...getModelFolderState(), canceled: true };
  const picked = await dialog.showOpenDialog(window, {
    title: mainT('main_dialog_model_folder'),
    properties: ['openDirectory', 'createDirectory']
  });
  if (picked.canceled || !picked.filePaths[0]) return { ...getModelFolderState(), canceled: true };
  const folder = picked.filePaths[0];
  const problem = checkModelFolder(folder, forbiddenFolders());
  if (problem) return { ...getModelFolderState(), refused: problem };
  await writeSettings({ ...readSettings(), folder });
  return getModelFolderState();
}

/** Back to the default folder in app data. The custom folder and its files stay as they are. */
export async function useAppModelFolder(): Promise<ModelFolderState> {
  await writeSettings({ ...readSettings(), folder: null });
  return getModelFolderState();
}

export async function setListUserPlacedModels(on: unknown): Promise<ModelFolderState> {
  await writeSettings({ ...readSettings(), listUserPlaced: on === true });
  return getModelFolderState();
}

/**
 * Full reset: removes the models in app data and goes back to the default folder.
 * A custom folder is layer 3: its files are never deleted.
 */
export async function resetModelStore(): Promise<void> {
  // The choice first: a file held open elsewhere can make the folder removal fail, and the choice must still go back
  await fsp.rm(settingsPath(), { force: true });
  for (const write of openWrites.values()) await discard(write);
  openWrites.clear();
  await fsp.rm(embeddingModelsDir(), { recursive: true, force: true });
}
