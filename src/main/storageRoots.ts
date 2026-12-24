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
import { createHash } from 'node:crypto';

/** Marker saying that app data and workspace are kept together under one folder: { "root": "<absolute path>" } */
export const DATA_LOCATION_FILE = 'data-location.json';

/** The file in Data that makes a folder layout portable; the folder names alone could match a normal install */
export const PORTABLE_MARKER_FILE = 'portable.json';

/**
 * The same location as DATA_LOCATION_FILE, as a UTF-16LE INI file ([Data] Root=...) for the NSIS uninstaller,
 * which cannot read JSON with Japanese paths. Lives in the installed default config folder only.
 */
export const UNINSTALL_LOCATION_FILE = 'uninstall-location.ini';

const APP_DIRNAME = 'App';
const DATA_DIRNAME = 'Data';
const WORKSPACE_DIRNAME = 'Workspace';
const DEFAULT_WORKSPACE_DIRNAME = 'voe-workspace';
/** The built-in name of earlier releases (0.3.149 and before) */
const PREVIOUS_WORKSPACE_DIRNAME = 'VectOrEdit';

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

function realPath(p: string): string | null {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return null;
  }
}

/** True when the root (resolved through links and 8.3 names) is inside a forbidden folder, or cannot be resolved */
function isForbiddenRoot(root: string, forbidden: string[]): boolean {
  const real = realPath(root);
  if (real === null) return true;
  return forbidden.some((dir) => isInside(real, realPath(dir) ?? dir) || isInside(root, dir));
}

/** Failed copies a marker may record before the copy is no longer tried at start */
export const MAX_COPY_ATTEMPTS = 3;

type Marker = { root: string; attempts: number; lastError: string | null };

/** The root the marker names, when it can be used: an existing folder outside every forbidden one */
function readMarker(file: string, forbidden: string[]): Marker | null {
  let parsed: { root?: unknown; attempts?: unknown; lastError?: unknown };
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) ?? {};
  } catch {
    return null;
  }
  const root = parsed.root;
  if (typeof root !== 'string' || !path.isAbsolute(root) || !isDirectory(root)) return null;
  if (isForbiddenRoot(root, forbidden)) {
    console.warn('[storage] The chosen data location is inside an app folder or cannot be resolved, and is ignored:', root);
    return null;
  }
  const attempts = typeof parsed.attempts === 'number' && Number.isInteger(parsed.attempts) && parsed.attempts > 0 ? parsed.attempts : 0;
  const lastError = typeof parsed.lastError === 'string' ? parsed.lastError.slice(0, 200) : null;
  return { root, attempts, lastError };
}

/** Writes the marker through a temporary file and a rename, so a reader never sees half a file */
function writeMarkerFile(file: string, content: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(content), 'utf-8');
  fs.renameSync(`${file}.tmp`, file);
}

/**
 * Writes or removes the uninstaller's location file: UTF-16LE with a BOM, as NSIS ReadINIStr reads it.
 * Never throws: a failure here must not fail the folder choice; the next start writes the file again.
 */
function writeUninstallLocation(root: string | null): void {
  if (!uninstallLocationFile) return;
  try {
    if (root === null) {
      fs.rmSync(uninstallLocationFile, { force: true });
      return;
    }
    fs.mkdirSync(path.dirname(uninstallLocationFile), { recursive: true });
    const tmp = `${uninstallLocationFile}.tmp`;
    // The BOM (U+FEFF) is written first so NSIS reads the file as Unicode
    const CRLF = String.fromCharCode(13) + String.fromCharCode(10);
    fs.writeFileSync(tmp, Buffer.from(String.fromCharCode(0xfeff) + '[Data]' + CRLF + 'Root=' + root + CRLF, 'utf16le'));
    fs.renameSync(tmp, uninstallLocationFile);
  } catch (err) {
    console.warn('[storage] Could not update the uninstaller location file:', err);
  }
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
/** The uninstaller's copy of the location; null in the portable version, which has no uninstaller */
let uninstallLocationFile: string | null = null;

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
    uninstallLocationFile = null;
  } else {
    markerFile = path.join(defaultData, 'config', DATA_LOCATION_FILE);
    markerForbidden = [defaultData, path.dirname(app.getPath('exe'))];
    uninstallLocationFile = path.join(defaultData, 'config', UNINSTALL_LOCATION_FILE);
  }
  const marker = readMarker(markerFile, markerForbidden);
  marked = marker?.root ?? null;
  copyAttempts = marker?.attempts ?? 0;
  copyLastError = marker?.lastError ?? null;
  // Derived from the marker at every start, so a choice made before this file existed, or a marker dropped or reset
  // by another path, never leaves the uninstaller with a missing or stale location. No file while the copy is given up.
  writeUninstallLocation(marker && marker.attempts < MAX_COPY_ATTEMPTS ? marker.root : null);
  const dataExisted = marked !== null && fs.existsSync(path.join(marked, DATA_DIRNAME));
  // The copy is for the installed version only: in the portable version the previous data is its own Data folder,
  // and the userData under %APPDATA% belongs to the normal install
  if (marker && !portable && !dataExisted && isDirectory(defaultData)) {
    if (marker.attempts >= MAX_COPY_ATTEMPTS) {
      console.warn(`[storage] The copy to the chosen folder failed ${marker.attempts} times and is not tried again; the default places are used. Choose the folder again to retry.`, marker.root);
      return;
    }
    // First start after the choice: the copy runs after the single instance lock (finishPendingDataCopy)
    pendingCopy = { from: defaultData, root: marker.root };
    return;
  }
  chosenRoot = [marked, portableRoot].find((root): root is string => root !== null && useDataFolder(root)) ?? null;
  if (portable && marked !== null && chosenRoot === marked && !dataExisted) {
    console.warn('[storage] The portable version created an empty Data folder in the chosen location; nothing was copied into it:', marked);
  }
}

/** Copy of the previous app data into the chosen folder: kept app data only (no caches, logs or models). */
export type DataCopyResult = 'none' | 'copied' | 'failed';

let pendingCopy: { from: string; root: string } | null = null;
let copyResult: DataCopyResult = 'none';
/** Failed copies the marker records, counting this start's failure; 0 when there is no marker */
let copyAttempts = 0;
let copyLastError: string | null = null;

/** Outcome of the copy at this start, for the settings page and tests */
export const dataCopyOutcome = (): DataCopyResult => copyResult;

/** Failed copies recorded for the chosen folder and the last reason; the settings page can show them */
export const dataCopyFailures = (): { attempts: number; lastError: string | null } => ({ attempts: copyAttempts, lastError: copyLastError });

const COPY_SKIP_TOP = new Set([
  'Cache', 'Code Cache', 'GPUCache', 'GPUPersistentCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'DawnCache',
  'Crashpad', 'logs', 'tmp', 'Service Worker', 'SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile',
  'DevToolsActivePort',
  // API keys stay in the old place; the user enters them again (owner decision C6, option A)
  'secrets',
]);

/** Relative paths not copied: the marker belongs to the default place, the models are large and SR-06 moves them */
const COPY_SKIP_REL = [path.join('config', DATA_LOCATION_FILE), path.join('config', UNINSTALL_LOCATION_FILE), path.join('Vector', 'EmbeddingModels')];
const COPY_DONE_FILE = 'copy-done.json';
/** Top-level folders left out on purpose that copy-done.json still lists, so the user can be told */
const COPY_REPORT_TOP = new Set(['secrets']);
/** Extra space kept free after the copy, on top of 10% of the data size */
const COPY_MARGIN_BYTES = 50 * 1024 * 1024;

function skipForCopy(rel: string): boolean {
  const top = rel.split(path.sep)[0];
  return COPY_SKIP_TOP.has(top) || COPY_SKIP_REL.some((skip) => rel === skip || rel.startsWith(`${skip}${path.sep}`));
}

type CopyItem = { rel: string; kind: 'file' | 'dir'; size: number };
type CopyList = { items: CopyItem[]; skipped: string[] };

/** Files and folders to copy (empty folders included), and the links or special entries left out */
function listCopyFiles(base: string, dir = base, out: CopyList = { items: [], skipped: [] }): CopyList {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = path.relative(base, abs);
    if (skipForCopy(rel)) {
      if (COPY_REPORT_TOP.has(rel)) out.skipped.push(rel);
      continue;
    }
    if (entry.isDirectory()) {
      out.items.push({ rel, kind: 'dir', size: 0 });
      listCopyFiles(base, abs, out);
    } else if (entry.isFile()) out.items.push({ rel, kind: 'file', size: fs.statSync(abs).size });
    else out.skipped.push(rel);
  }
  return out;
}

/**
 * True when the last copy into this folder left the API keys behind and none have been entered since:
 * copy-done.json lists `secrets` and the secrets folder holds no file (read-only, for the settings page)
 */
export function apiKeysNeedReentry(): boolean {
  try {
    const done = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), COPY_DONE_FILE), 'utf-8'));
    if (!Array.isArray(done.skippedPaths) || !done.skippedPaths.includes('secrets')) return false;
    const dir = secretsDir();
    return !fs.existsSync(dir) || fs.readdirSync(dir).length === 0;
  } catch {
    return false;
  }
}

const HASH_CHUNK_BYTES = 1024 * 1024;

/** SHA-256 of a file, read 1 MiB at a time so a large file is never held in memory */
export function sha256(file: string): string {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(HASH_CHUNK_BYTES);
  const fd = fs.openSync(file, 'r');
  try {
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, HASH_CHUNK_BYTES, null);
      if (read === 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

/** Free bytes on the drive of <root>; null when the platform does not report it */
function freeBytes(root: string): number | null {
  try {
    const stats = fs.statfsSync(root);
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}

/** Removes a folder and never throws: cleanup must not stop the start */
function removeQuietly(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (err) {
    console.warn('[storage] Could not remove the temporary copy:', dir, err);
  }
}

function sameCopyList(a: CopyItem[], b: CopyItem[]): boolean {
  if (a.length !== b.length) return false;
  const known = new Map(a.map((f) => [f.rel, `${f.kind}:${f.size}`]));
  return b.every((f) => known.get(f.rel) === `${f.kind}:${f.size}`);
}

/** Counts the failure in the marker (tmp file, then rename) and returns the new count */
function recordCopyFailure(root: string, err: unknown): void {
  copyAttempts += 1;
  copyLastError = (err instanceof Error ? err.message : String(err)).slice(0, 200);
  if (!markerFile) return;
  try {
    writeMarkerFile(markerFile, { root, attempts: copyAttempts, lastError: copyLastError });
  } catch (writeErr) {
    console.warn('[storage] Could not record the failed copy in the marker:', writeErr);
  }
}

/**
 * Called at start once the single instance lock is held and the copy has run. The lock belongs to the userData
 * folder it was taken for, so after the copy moved userData it is released and taken again on the new folder.
 * False means another instance already holds the new folder: the caller must quit.
 */
export function retakeLockAfterCopy(result: DataCopyResult): boolean {
  if (result !== 'copied') return true;
  app.releaseSingleInstanceLock();
  return app.requestSingleInstanceLock({ appVersion: app.getVersion() });
}

/**
 * Runs once the single instance lock is held, before ready and before prepareTempDir: copies the previous app data
 * into <root>\Data, verifies the file list, sizes and hashes, then makes it userData. On failure the temporary copy is
 * removed, the app keeps the default places, and the failure is counted in the marker: the next start tries again until
 * MAX_COPY_ATTEMPTS failures. Links and special entries are left out and recorded in copy-done.json.
 * On 'copied' the caller must run retakeLockAfterCopy.
 */
export function finishPendingDataCopy(): DataCopyResult {
  if (!pendingCopy) return copyResult;
  const { from, root } = pendingCopy;
  pendingCopy = null;
  const to = path.join(root, DATA_DIRNAME);
  const tmp = path.join(root, `${DATA_DIRNAME}.tmp`);
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    const { items: expected, skipped } = listCopyFiles(from);
    const needed = expected.reduce((sum, item) => sum + item.size, 0);
    const free = freeBytes(root);
    if (free !== null && free < needed * 1.1 + COPY_MARGIN_BYTES) {
      throw new Error(`not enough free space: ${needed} bytes needed, ${free} bytes free`);
    }
    const dirs: CopyItem[] = [];
    for (const item of expected) {
      const source = path.join(from, item.rel);
      const target = path.join(tmp, item.rel);
      if (item.kind === 'dir') {
        fs.mkdirSync(target, { recursive: true });
        dirs.push(item);
        continue;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const sourceHash = sha256(source);
      fs.copyFileSync(source, target);
      if (sourceHash !== sha256(target)) throw new Error(`the copy of ${item.rel} differs from the source`);
      const stat = fs.statSync(source);
      fs.utimesSync(target, stat.atime, stat.mtime);
    }
    // Folders last and deepest first, so writing their contents does not change the dates just set
    for (const dir of dirs.reverse()) {
      const stat = fs.statSync(path.join(from, dir.rel));
      fs.utimesSync(path.join(tmp, dir.rel), stat.atime, stat.mtime);
    }
    const copied = listCopyFiles(tmp).items;
    if (!sameCopyList(expected, copied)) throw new Error('the copied files do not match the source');
    const files = copied.filter((item) => item.kind === 'file').length;
    const bytes = copied.reduce((sum, item) => sum + item.size, 0);
    fs.writeFileSync(
      path.join(tmp, COPY_DONE_FILE),
      JSON.stringify({ at: new Date().toISOString(), files, bytes, skipped: skipped.length, skippedPaths: skipped }),
      'utf-8'
    );
    fs.renameSync(tmp, to);
    app.setPath('userData', to);
    chosenRoot = root;
    copyResult = 'copied';
    if (copyAttempts > 0 && markerFile) {
      // Earlier failures no longer count once the copy has worked
      copyAttempts = 0;
      copyLastError = null;
      try {
        writeMarkerFile(markerFile, { root });
      } catch (writeErr) {
        console.warn('[storage] Could not clear the failure count in the marker:', writeErr);
      }
    }
    if (skipped.length > 0) console.warn('[storage] Links or special entries were not copied:', skipped);
    console.warn('[storage] App data copied to the chosen folder:', to, `(${files} files, ${bytes} bytes)`);
  } catch (err) {
    removeQuietly(tmp);
    copyResult = 'failed';
    recordCopyFailure(root, err);
    console.warn(
      copyAttempts >= MAX_COPY_ATTEMPTS
        ? `[storage] The app data copy failed ${copyAttempts} times and is not tried again; the default places are used. Choose the folder again to retry. Last reason:`
        : `[storage] The app data copy failed (${copyAttempts} of ${MAX_COPY_ATTEMPTS}); the default places are used and the next start tries again:`,
      err
    );
  }
  return copyResult;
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
    writeUninstallLocation(null);
    return { ok: true };
  }
  if (!path.isAbsolute(root)) return { ok: false, problem: 'not-absolute' };
  if (!isDirectory(root)) return { ok: false, problem: 'not-folder' };
  const real = realPath(root);
  if (real === null) return { ok: false, problem: 'not-folder' };
  if (isForbiddenRoot(root, markerForbidden)) return { ok: false, problem: 'inside-app' };
  let probe: string;
  try {
    // Checks the folder accepts a write, and leaves nothing behind: a Data folder here would make the next start skip the copy
    probe = fs.mkdtempSync(path.join(root, '.vect-probe-'));
  } catch {
    return { ok: false, problem: 'not-writable' };
  }
  try {
    fs.rmdirSync(probe);
  } catch {
    removeQuietly(probe);
  }
  try {
    // A new choice starts the failure count again (no attempts in the marker)
    writeUninstallLocation(root);
    writeMarkerFile(markerFile, { root });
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
export function defaultWorkspaceRoot(): string {
  if (chosenRoot) return path.join(chosenRoot, WORKSPACE_DIRNAME);
  const documents = app.getPath('documents');
  const current = path.join(documents, DEFAULT_WORKSPACE_DIRNAME);
  const previous = path.join(documents, PREVIOUS_WORKSPACE_DIRNAME);
  // WHY: an update must not move where someone who never chose a folder saves. Nothing is moved or deleted
  return !fs.existsSync(current) && isDirectory(previous) ? previous : current;
}

export const guidelinesDir = (workspace: string): string => path.join(workspace, 'Vector', 'Collection', 'Guidelines');
export const knowledgeDir = (workspace: string): string => path.join(workspace, 'Vector', 'Collection', 'Knowledge');
