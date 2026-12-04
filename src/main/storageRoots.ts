/**
 * @api-source electron: app
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-04 (app module page; breaking changes read down to part of 23.0; skill electron-api)
 */
/**
 * Where the app writes (ADR-13): the layer 2 root (app data), the default layer 3 root (workspace) and their rooms.
 * Portable detection and the data location marker are rules of this module; callers only ask for paths.
 */
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/** Marker saying that app data and workspace are kept together under one folder: { "root": "<absolute path>" } */
export const DATA_LOCATION_FILE = 'data-location.json';

const APP_DIRNAME = 'App';
const DATA_DIRNAME = 'Data';
const WORKSPACE_DIRNAME = 'Workspace';
const DEFAULT_WORKSPACE_DIRNAME = 'VectOrEdit';

/** The folder holding Data and Workspace; null means the installed default places */
let chosenRoot: string | null = null;
let portable = false;

function isInside(candidate: string, parent: string): boolean {
  const rel = path.relative(parent, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function isDirectory(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** The folder holding App and Data when the running exe is in a portable layout */
function findPortableRoot(): string | null {
  const exeDir = path.dirname(app.getPath('exe'));
  if (path.basename(exeDir).toLowerCase() !== APP_DIRNAME.toLowerCase()) return null;
  const root = path.dirname(exeDir);
  return isDirectory(path.join(root, DATA_DIRNAME)) ? root : null;
}

/** The root the marker names, when it can be used: an existing folder outside every forbidden one */
function readMarker(file: string, forbidden: string[]): string | null {
  let root: unknown;
  try {
    root = JSON.parse(fs.readFileSync(file, 'utf-8'))?.root;
  } catch {
    return null;
  }
  if (typeof root !== 'string' || !path.isAbsolute(root) || !isDirectory(root)) return null;
  if (forbidden.some((dir) => isInside(root as string, dir))) {
    console.warn('[storage] The chosen data location is inside an app folder and is ignored:', root);
    return null;
  }
  return root;
}

/**
 * Points userData at the layer 2 root. Call once at the start of the main process, before app ready
 * and before the single instance lock (the lock belongs to userData).
 */
export function applyStorageRoots(): void {
  const portableRoot = findPortableRoot();
  portable = portableRoot !== null;
  if (portableRoot) {
    const data = path.join(portableRoot, DATA_DIRNAME);
    chosenRoot = readMarker(path.join(data, DATA_LOCATION_FILE), [data, path.join(portableRoot, APP_DIRNAME)]) ?? portableRoot;
  } else {
    const data = app.getPath('userData');
    chosenRoot = readMarker(path.join(data, 'config', DATA_LOCATION_FILE), [data, path.dirname(app.getPath('exe'))]);
  }
  if (chosenRoot) {
    const data = path.join(chosenRoot, DATA_DIRNAME);
    fs.mkdirSync(data, { recursive: true });
    app.setPath('userData', data);
  }
}

/** Empties <layer 2>/tmp and makes it TMP and TEMP. Call only in the instance that holds the single instance lock. */
export function prepareTempDir(): void {
  const dir = tmpDir();
  let names: string[];
  try {
    fs.mkdirSync(dir, { recursive: true });
    names = fs.readdirSync(dir);
  } catch (err) {
    console.warn('[storage] Could not prepare the temp folder:', err);
    return;
  }
  for (const name of names) {
    try {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    } catch (err) {
      console.warn('[storage] Could not remove a temporary file:', err);
    }
  }
  process.env.TMP = dir;
  process.env.TEMP = dir;
}

export const installMode = (): 'installed' | 'portable' => (portable ? 'portable' : 'installed');

export const dataRoot = (): string => app.getPath('userData');
const room = (...parts: string[]): string => path.join(dataRoot(), ...parts);

export const configDir = (): string => room('config');
export const secretsDir = (): string => room('secrets');
export const dataDir = (): string => room('data');
export const logDir = (): string => room('logs');
export const fontsDir = (): string => room('fonts');
export const draftsDir = (): string => room('drafts');
export const sessionsDir = (): string => room('sessions');
export const tmpDir = (): string => room('tmp');
export const embeddingModelsDir = (): string => room('Vector', 'EmbeddingModels');

/** The built-in workspace; the user can choose another one (fileSystem.ts) */
export const defaultWorkspaceRoot = (): string =>
  chosenRoot ? path.join(chosenRoot, WORKSPACE_DIRNAME) : path.join(app.getPath('documents'), DEFAULT_WORKSPACE_DIRNAME);

export const guidelinesDir = (workspace: string): string => path.join(workspace, 'Vector', 'Collection', 'Guidelines');
export const knowledgeDir = (workspace: string): string => path.join(workspace, 'Vector', 'Collection', 'Knowledge');
