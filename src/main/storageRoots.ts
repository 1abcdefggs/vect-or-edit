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

/** The file in Data that makes a folder layout portable; the folder names alone could match a normal install */
export const PORTABLE_MARKER_FILE = 'portable.json';

const APP_DIRNAME = 'App';
const DATA_DIRNAME = 'Data';
const WORKSPACE_DIRNAME = 'Workspace';
const DEFAULT_WORKSPACE_DIRNAME = 'VectOrEdit';

/** The folder holding Data and Workspace; null means the installed default places */
let chosenRoot: string | null = null;
let portable = false;

export function isInside(candidate: string, parent: string): boolean {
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

/** The folder holding App and Data (with the portable marker) when the running exe is in a portable layout */
function findPortableRoot(): string | null {
  const exeDir = path.dirname(app.getPath('exe'));
  if (path.basename(exeDir).toLowerCase() !== APP_DIRNAME.toLowerCase()) return null;
  const root = path.dirname(exeDir);
  return fs.existsSync(path.join(root, DATA_DIRNAME, PORTABLE_MARKER_FILE)) ? root : null;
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

/** Makes <root>/Data the userData folder. False, with a warning, when it cannot be written. */
function useDataFolder(root: string): boolean {
  const data = path.join(root, DATA_DIRNAME);
  try {
    fs.mkdirSync(data, { recursive: true });
    fs.rmdirSync(fs.mkdtempSync(path.join(data, '.probe-')));
    app.setPath('userData', data);
    return true;
  } catch (err) {
    console.warn('[storage] The data folder cannot be used, falling back to the default one:', data, err);
    return false;
  }
}

/**
 * Points userData at the layer 2 root. Call once at the start of the main process, before app ready
 * and before the single instance lock (the lock belongs to userData).
 */
/** Where the marker is kept, remembered before userData moves (the default userData path is lost after setPath). */
let markerFile: string | null = null;
let markerForbidden: string[] = [];

export function applyStorageRoots(): void {
  const defaultData = app.getPath('userData');
  const portableRoot = findPortableRoot();
  // electron-builder's portable target unpacks to the temp folder, so only its environment variable shows it
  portable = portableRoot !== null || Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
  let marked: string | null;
  if (portableRoot) {
    const data = path.join(portableRoot, DATA_DIRNAME);
    markerFile = path.join(data, DATA_LOCATION_FILE);
    markerForbidden = [data, path.join(portableRoot, APP_DIRNAME)];
  } else {
    markerFile = path.join(defaultData, 'config', DATA_LOCATION_FILE);
    markerForbidden = [defaultData, path.dirname(app.getPath('exe'))];
  }
  marked = readMarker(markerFile, markerForbidden);
  chosenRoot = [marked, portableRoot].find((root): root is string => root !== null && useDataFolder(root)) ?? null;
  if (marked && chosenRoot === marked) {
    console.warn('[storage] Using the chosen data folder. Nothing is copied from the previous one (keys, settings, browser storage):', dataRoot());
  }
}

export type DataLocationProblem = 'not-absolute' | 'not-folder' | 'inside-app' | 'not-writable' | 'no-marker-place';

/**
 * Writes the marker that the next start reads (a change takes effect after a restart). null removes it, which
 * returns the app to the default places. The folder must be absolute, exist, sit outside the app folders, and
 * accept a write into its Data subfolder. Nothing is copied here.
 */
export function writeDataLocation(root: string | null): { ok: true } | { ok: false; problem: DataLocationProblem } {
  if (!markerFile) return { ok: false, problem: 'no-marker-place' };
  if (root === null) {
    fs.rmSync(markerFile, { force: true });
    return { ok: true };
  }
  if (!path.isAbsolute(root)) return { ok: false, problem: 'not-absolute' };
  if (!isDirectory(root)) return { ok: false, problem: 'not-folder' };
  if (markerForbidden.some((dir) => isInside(root, dir))) return { ok: false, problem: 'inside-app' };
  try {
    const probe = path.join(root, DATA_DIRNAME);
    fs.mkdirSync(probe, { recursive: true });
    fs.rmdirSync(fs.mkdtempSync(path.join(probe, '.probe-')));
  } catch {
    return { ok: false, problem: 'not-writable' };
  }
  try {
    fs.mkdirSync(path.dirname(markerFile), { recursive: true });
    fs.writeFileSync(`${markerFile}.tmp`, JSON.stringify({ root }), 'utf-8');
    fs.renameSync(`${markerFile}.tmp`, markerFile);
  } catch {
    return { ok: false, problem: 'not-writable' };
  }
  return { ok: true };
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
  app.setPath('temp', dir);
  process.env.TMP = dir;
  process.env.TEMP = dir;
}

/** The app data root in use now (null: the default places). A marker written in this run takes effect at the next start. */
export const activeDataRoot = (): string | null => chosenRoot;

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
