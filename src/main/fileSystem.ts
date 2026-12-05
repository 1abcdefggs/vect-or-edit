/**
 * @api-source electron: app, dialog
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-11-19 (checked against the breaking-changes page; skill electron-api)
 */
import { mainT } from './i18n';
import { dialog, app } from 'electron';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { getMainWindow } from './windowManager';
import { checkFolderName, type FolderNameProblem } from '../shared/folderName';
import { formatOfName } from '../shared/documentFormat';
import { createSavePathAllowlist } from './savePathAllowlist';
import { listTopFiles, moveTopFiles, readAnswer, writeAnswer, chooseFolderName, recordMoves, findMovedCopies } from './workspaceMigration';
import { saveStartDir } from './saveStartDir';
import { rememberVersion, blockDirectWrite, isBlocked } from './fileVersions';
import { configDir, secretsDir, dataDir, defaultWorkspaceRoot, dataRoot } from './storageRoots';
import { settingsFilePath } from './settingsFile';

// Paths the user chose in a dialog during this run; only these may be overwritten without asking again (see savePathAllowlist.ts)
const savePaths = createSavePathAllowlist();
export const isSaveApproved = (target: string) => savePaths.isApproved(target);
export const approveSaveFile = (target: string) => savePaths.approveFile(target);

// The folder of the last export, kept apart from saving. The file keeps its old name so an earlier choice carries over.
function lastExportDirFile(): string {
  return path.join(configDir(), 'last-save-dir.json');
}

async function getLastExportDir(): Promise<string | null> {
  try {
    const data = JSON.parse(await fsPromises.readFile(lastExportDirFile(), 'utf-8'));
    return typeof data?.dir === 'string' && fs.existsSync(data.dir) ? data.dir : null;
  } catch {
    return null;
  }
}

async function setLastExportDir(dir: string): Promise<void> {
  try {
    await fsPromises.writeFile(lastExportDirFile(), JSON.stringify({ dir }), 'utf-8');
  } catch (err) {
    console.warn('[Export] Could not remember the export folder:', err);
  }
}

/**
 * Writes to a temporary file in the same folder, then renames it over the target. A crash while writing
 * leaves the old file intact instead of a half-written one.
 */
async function writeFileAtomic(target: string, content: string) {
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${Date.now()}.tmp`);
  try {
    await fsPromises.writeFile(tmp, content, 'utf-8');
    await fsPromises.rename(tmp, target);
  } catch (err) {
    await fsPromises.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/** The save target waiting for the user's consent */
let heldPath: string | null = null;

export async function saveFile(content: string, defaultName?: string, forceDialog = false, openElsewhere: string[] = [], overwriteHeld = false) {
  try {
    // The user agreed to overwrite a path held by another tab: that one write needs no second dialog
    if (overwriteHeld && defaultName && defaultName === heldPath) {
      heldPath = null;
      await writeFileAtomic(defaultName, content);
      savePaths.approveFile(defaultName);
      rememberVersion(defaultName, content);
      return { success: true, filePath: defaultName };
    }
    // Overwrite directly only a path the user already chose in a dialog this run; any other absolute path goes through the dialog
    if (!forceDialog && defaultName && path.isAbsolute(defaultName) && savePaths.isApproved(defaultName) && !isBlocked(defaultName)) {
      await writeFileAtomic(defaultName, content);
      rememberVersion(defaultName, content);
      return { success: true, filePath: defaultName };
    }
    const startDir = saveStartDir(defaultName, (await getDefaultWorkspace(false)).path, fs.existsSync);
    const result = await showSaveDialogAndWrite(content, defaultName, startDir, mainT('main_dialog_save_file'), saveFilters(defaultName), openElsewhere);
    // Only a saved document may be overwritten without asking again; an export is a copy
    if (result.filePath) {
      savePaths.approveFile(result.filePath);
      rememberVersion(result.filePath, content);
    }
    return result;
  } catch (err: any) {
    console.error('Failed to save file:', err);
    return { success: false, error: err.message };
  }
}

/** Writes a copy to a place the user picks. The dialog starts in the folder of the last export. */
export async function exportFile(content: string, defaultName?: string) {
  try {
    const startDir = await getLastExportDir() ?? (await getDefaultWorkspace(false)).path;
    const result = await showSaveDialogAndWrite(content, defaultName, startDir, mainT('main_dialog_export_file'), exportFilters(defaultName));
    if (result.filePath) await setLastExportDir(path.dirname(result.filePath));
    return result;
  } catch (err: any) {
    console.error('Failed to export file:', err);
    return { success: false, error: err.message };
  }
}

const ALL_FILES = { name: 'All Files', extensions: ['*'] };
const MARKDOWN_FILTER = { name: 'Markdown', extensions: ['md', 'markdown'] };
const TEXT_FILTER = { name: 'Text', extensions: ['txt'] };

// The dialog offers the format the file name implies first: a Text document is saved as .txt, a Markdown one as .md
function saveFilters(defaultName?: string) {
  const textFirst = formatOfName(path.basename(defaultName || 'untitled.md')) === 'text';
  return [...(textFirst ? [TEXT_FILTER, MARKDOWN_FILTER] : [MARKDOWN_FILTER, TEXT_FILTER]), ALL_FILES];
}

// An export has one format, the one of its default name
function exportFilters(defaultName?: string) {
  const ext = path.extname(defaultName || 'untitled.md').slice(1).toLowerCase();
  if (!ext) return [ALL_FILES];
  const known = [MARKDOWN_FILTER, TEXT_FILTER].find(filter => filter.extensions.includes(ext));
  return [known ?? { name: ext, extensions: [ext] }, ALL_FILES];
}

async function showSaveDialogAndWrite(
  content: string,
  defaultName: string | undefined,
  startDir: string | undefined,
  title: string,
  filters: Electron.FileFilter[],
  openElsewhere: string[] = []
) {
  const mainWindow = getMainWindow();
  if (!mainWindow) return { success: false, error: 'No main window' };
  const defaultPath = defaultName ? path.basename(defaultName) : 'untitled.md';
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title,
    defaultPath: startDir ? path.join(startDir, defaultPath) : defaultPath,
    filters
  });

  if (canceled || !filePath) {
    return { success: false, canceled: true };
  }

  // Another tab holds this file: nothing is written until the user agrees
  if (openElsewhere.some((p) => path.resolve(p).toLowerCase() === path.resolve(filePath).toLowerCase())) {
    heldPath = filePath;
    return { success: false, heldPath: filePath };
  }
  await writeFileAtomic(filePath, content);
  return { success: true, filePath };
}

/**
 * Decodes file bytes using BOM, then UTF-8, then Shift_JIS. Falls back to UTF-8 when none fits.
 */
export function decodeText(buffer: Buffer): { encoding: string; text: string; lossy?: boolean } {
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    try {
      return { encoding: 'UTF-8', text: new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(3)) };
    } catch {
      return { encoding: 'UTF-8', text: buffer.subarray(3).toString('utf-8'), lossy: true };
    }
  }
  if (buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { encoding: 'UTF-16LE', text: buffer.subarray(2).toString('utf16le') };
  }
  try {
    return { encoding: 'UTF-8', text: new TextDecoder('utf-8', { fatal: true }).decode(buffer) };
  } catch { /* not valid UTF-8 */ }
  try {
    return { encoding: 'Shift_JIS', text: new TextDecoder('shift_jis', { fatal: true }).decode(buffer) };
  } catch { /* not valid Shift_JIS, or the decoder is unavailable */ }
  // Neither fits: the text has replacement characters and must not be written back unasked
  return { encoding: 'UTF-8', text: buffer.toString('utf-8'), lossy: true };
}

/** Saving writes UTF-8: only a file read as UTF-8 without replacement keeps its path. */
export const keepsPath = (decoded: { encoding: string; lossy?: boolean }): boolean =>
  decoded.encoding === 'UTF-8' && !decoded.lossy;

export async function openFile() {
  const mainWindow = getMainWindow();
  if (!mainWindow) return { success: false, error: 'No main window' };
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: mainT('main_dialog_open_file'),
      properties: ['openFile']
    });

    if (canceled || filePaths.length === 0) {
      return { success: false, canceled: true };
    }

    const filePath = filePaths[0];
    const buffer = await fsPromises.readFile(filePath);
    const decoded = decodeText(buffer);
    const keeps = keepsPath(decoded);
    if (keeps) {
      savePaths.approveFile(filePath);
      rememberVersion(filePath, buffer);
    } else {
      // Also withdraws an earlier approval: the file is written only through the dialog
      blockDirectWrite(filePath);
    }
    return { success: true, filePath, fileName: path.basename(filePath), content: decoded.text, encoding: decoded.encoding, keepsPath: keeps };
  } catch (err: any) {
    console.error('Failed to open file:', err);
    return { success: false, error: err.message };
  }
}

export async function openWorkspace() {
  const mainWindow = getMainWindow();
  if (!mainWindow) return { success: false, error: 'No main window' };
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: mainT('main_dialog_open_workspace'),
      properties: ['openDirectory']
    });

    if (canceled || filePaths.length === 0) {
      return { success: false, canceled: true };
    }

    const folderPath = filePaths[0];
    savePaths.approveFolder(folderPath);
    const dirents = await fsPromises.readdir(folderPath, { withFileTypes: true });
    const mdFiles = dirents
      .filter(d => d.isFile() && (d.name.endsWith('.md') || d.name.endsWith('.txt')))
      .map(d => path.join(folderPath, d.name));

    return { success: true, folderPath, files: mdFiles };
  } catch (err: any) {
    console.error('Failed to open workspace:', err);
    return { success: false, error: err.message };
  }
}

/** What the save-folder functions answer (mirrors DefaultWorkspaceResponse in preload/types.ts) */
export interface WorkspaceResult {
  success: boolean;
  path?: string;
  exists?: boolean;
  isBuiltIn?: boolean;
  canceled?: boolean;
  problem?: FolderNameProblem;
  error?: string;
}

// AppData subdirectories for organized storage (their places are decided in storageRoots.ts)

// Ensure AppData subdirectories exist
async function ensureAppDataDirs(): Promise<void> {
  await fsPromises.mkdir(configDir(), { recursive: true }).catch(err => {
    console.warn('[AppData] Could not create config dir:', err);
  });
  await fsPromises.mkdir(secretsDir(), { recursive: true }).catch(err => {
    console.warn('[AppData] Could not create secrets dir:', err);
  });
  await fsPromises.mkdir(dataDir(), { recursive: true }).catch(err => {
    console.warn('[AppData] Could not create data dir:', err);
  });
}

// The chosen save folder lives in userData, not in the folder itself.
const WORKSPACE_LOCATION_FILE = 'workspace-location.json';

async function readChosenWorkspacePath(): Promise<string | null> {
  try {
    const raw = await fsPromises.readFile(path.join(configDir(), WORKSPACE_LOCATION_FILE), 'utf-8');
    const chosen = JSON.parse(raw)?.path;
    return typeof chosen === 'string' && path.isAbsolute(chosen) ? chosen : null;
  } catch {
    return null;
  }
}

/**
 * Migrate old files from userData root to new subdirectories on first run.
 * Old locations:
 *   - userData/workspace-location.json → config/workspace-location.json
 *   - userData/last-save-dir.json → config/last-save-dir.json
 *   - userData/startup-appearance.json → config/startup-appearance.json
 */
async function migrateOldAppDataLayout(): Promise<void> {
  const userDataPath = dataRoot();
  const oldFiles = [
    { old: path.join(userDataPath, WORKSPACE_LOCATION_FILE), newDir: configDir() },
    { old: path.join(userDataPath, 'last-save-dir.json'), newDir: configDir() },
    { old: path.join(userDataPath, 'startup-appearance.json'), newDir: configDir() }
  ];

  for (const { old, newDir } of oldFiles) {
    try {
      if (fs.existsSync(old)) {
        await fsPromises.mkdir(newDir, { recursive: true });
        const fileName = path.basename(old);
        const newPath = path.join(newDir, fileName);
        if (!fs.existsSync(newPath)) {
          await fsPromises.rename(old, newPath);
          console.log(`[Migration] Moved ${fileName} to ${path.relative(userDataPath, newDir)}/`);
        }
      }
    } catch (err) {
      console.warn(`[Migration] Could not move ${path.basename(old)}:`, err);
    }
  }
}

/** Creates the app data folders and moves old files. Call after applyStorageRoots(). */
export function initAppData(): Promise<void> {
  return ensureAppDataDirs().then(() => migrateOldAppDataLayout()).catch(err => {
    console.warn('[AppData] Migration or directory creation failed:', err);
  });
}

/** Save folder for new documents: the folder the user chose, else Documents/VectOrEdit. */
export async function getDefaultWorkspace(createIfMissing?: boolean): Promise<WorkspaceResult> {
  try {
    let chosen = await readChosenWorkspacePath();
    let workspacePath = chosen || defaultWorkspaceRoot();
    let exists = fs.existsSync(workspacePath);

    if (!exists && createIfMissing) {
      try {
        await fsPromises.mkdir(workspacePath, { recursive: true });
        exists = true;
      } catch (err) {
        // The chosen folder is gone or unwritable (unplugged drive): fall back so settings keep working
        if (!chosen) throw err;
        console.warn(`[Workspace] Chosen save folder is unavailable, using the built-in one: ${workspacePath}`, err);
        chosen = null;
        workspacePath = defaultWorkspaceRoot();
        await fsPromises.mkdir(workspacePath, { recursive: true });
        exists = true;
      }
    }

    // The save folder is either the built-in one or the one the user chose in a dialog, so the app may write into it
    savePaths.approveFolder(workspacePath);
    return { success: true, path: workspacePath, exists, isBuiltIn: !chosen };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Makes `dir` the save folder. It is created and checked for write access first, so a folder that cannot be used
 * never becomes the saved choice. The built-in folder is stored as "no choice", which keeps "Use default" meaningful.
 */
async function persistWorkspacePath(dir: string) {
  await fsPromises.mkdir(dir, { recursive: true });
  await fsPromises.access(dir, fs.constants.W_OK);

  const pointer = path.join(configDir(), WORKSPACE_LOCATION_FILE);
  if (path.resolve(dir).toLowerCase() === path.resolve(defaultWorkspaceRoot()).toLowerCase()) {
    await fsPromises.rm(pointer, { force: true });
  } else {
    await fsPromises.mkdir(configDir(), { recursive: true });
    await fsPromises.writeFile(pointer, JSON.stringify({ path: dir }, null, 2), 'utf-8');
  }
}

/**
 * Lets the user pick another location for the save folder. The folder keeps its current name,
 * so the choice is "where", and the name is changed on its own (renameDefaultWorkspace).
 * The renderer then writes its settings into the new folder.
 */
export async function chooseDefaultWorkspace(): Promise<WorkspaceResult> {
  const mainWindow = getMainWindow();
  if (!mainWindow) return { success: false, error: 'No main window' };
  try {
    const current = await getDefaultWorkspace(false);
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: mainT('main_dialog_save_folder'),
      defaultPath: path.dirname(current.path as string),
      properties: ['openDirectory', 'createDirectory']
    });
    if (canceled || !filePaths?.length) return { success: false, canceled: true };

    await persistWorkspacePath(path.join(filePaths[0], path.basename(current.path as string)));
    return getDefaultWorkspace(true);
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/** Renames the save folder in place: the location stays and the new name is used from now on. Files are not moved. */
export async function renameDefaultWorkspace(rawName: unknown): Promise<WorkspaceResult> {
  const check = checkFolderName(rawName);
  if (!check.ok) return { success: false, problem: check.problem };
  try {
    const current = await getDefaultWorkspace(false);
    await persistWorkspacePath(path.join(path.dirname(current.path as string), check.name));
    return getDefaultWorkspace(true);
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/** Returns to the built-in folder (Documents/VectOrEdit). */
export async function resetDefaultWorkspace(): Promise<WorkspaceResult> {
  try {
    await fsPromises.rm(path.join(configDir(), WORKSPACE_LOCATION_FILE), { force: true });
    return getDefaultWorkspace(true);
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * The saved choice (pointer file value, or null for the built-in folder) held when the first-run setup opened.
 * It is read here, in the main process, so the renderer never supplies a path that restore would write back.
 * `undefined` means no snapshot was taken.
 */
let openingWorkspaceChoice: string | null | undefined;

export async function snapshotOpeningWorkspace(): Promise<void> {
  openingWorkspaceChoice = await readChosenWorkspacePath();
}

/**
 * Puts the save folder back to the choice held when the first-run setup opened (cancel restores steps 1-2).
 * Only the pointer is written; no folder is moved or renamed on disk. A null choice (built-in folder) clears the pointer.
 */
export async function restoreDefaultWorkspace(): Promise<WorkspaceResult> {
  if (openingWorkspaceChoice === undefined) return { success: false, error: 'No opening choice was saved' };
  const choice = openingWorkspaceChoice;
  openingWorkspaceChoice = undefined;
  try {
    if (choice === null) return resetDefaultWorkspace();
    await persistWorkspacePath(choice);
    return getDefaultWorkspace(true);
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

const migrationStateFile = (): string => path.join(configDir(), 'workspace-migration.json');
const moveRecordFile = (): string => path.join(configDir(), 'workspace-moves.json');

/** The working folder name in the app language; a folder made under the other language is reused */
function earlierFolderName(workspace: string, language: unknown): string {
  const [first, second] = language === 'ja' ? ['ja', 'en'] : ['en', 'ja'];
  return chooseFolderName(workspace, [first, second].map((l) => mainT('main_earlier_documents_folder', l)));
}

async function migrationWorkspace(): Promise<{ success: true; path: string } | { success: false; error?: string }> {
  const ws = await getDefaultWorkspace(false);
  return ws.success && ws.path ? { success: true, path: ws.path } : { success: false, error: ws.error };
}

/** Files at the top of the save folder, for the offer to move them into a working folder. */
export async function getTopFiles(language: unknown) {
  const ws = await migrationWorkspace();
  if (!ws.success) return ws;
  const files = await listTopFiles(ws.path);
  // The start-up offer is made only for documents, and only until the user has answered once
  const offer = files.documents.length > 0 && (await readAnswer(migrationStateFile(), ws.path)) === null;
  return { success: true as const, ...files, offer, folderName: earlierFolderName(ws.path, language) };
}

export async function moveTopFilesToFolder(confirmed: unknown, language: unknown) {
  const ws = await migrationWorkspace();
  if (!ws.success) return ws;
  const names = Array.isArray(confirmed) ? confirmed.filter((n): n is string => typeof n === 'string') : [];
  const result = await moveTopFiles(ws.path, earlierFolderName(ws.path, language), names);
  // Open tabs follow their files, so they keep saving without a dialog
  result.moved.forEach(({ to }) => savePaths.approveFile(to));
  try {
    await recordMoves(moveRecordFile(), result.moved);
    // A failed file leaves the offer open for the next start
    if (result.failed.length === 0) await writeAnswer(migrationStateFile(), ws.path, 'done');
  } catch (err) {
    // The files have moved: the renderer must still learn where they are
    console.warn('[Migration] Could not record the move:', err);
  }
  return { success: true as const, ...result };
}

export async function declineTopFilesMove() {
  const ws = await migrationWorkspace();
  if (!ws.success) return ws;
  await writeAnswer(migrationStateFile(), ws.path, 'declined');
  return { success: true as const };
}

/** Where missing paths went. A moved copy is writable without a dialog only if its old place was. */
export async function resolveMovedFiles(paths: unknown) {
  const asked = Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string' && path.isAbsolute(p)) : [];
  // Approves the save folder, so that the old places count as approved
  await getDefaultWorkspace(false);
  const found = await findMovedCopies(moveRecordFile(), asked);
  found.filter(({ from }) => savePaths.isApproved(from)).forEach(({ to }) => savePaths.approveFile(to));
  return found;
}

// Loads and saves share one chain, so a load cannot race a save or the move out of the workspace.
let settingsChain: Promise<unknown> = Promise.resolve();

function inSettingsChain<T>(run: () => Promise<T>): Promise<T> {
  const result = settingsChain.then(run, run);
  settingsChain = result;
  return result;
}

export function loadSettings(): Promise<{ success: boolean; settings?: any; error?: string }> {
  return inSettingsChain(readSettings);
}

async function readSettings(): Promise<{ success: boolean; settings?: any; error?: string }> {
  try {
    const ws = await getDefaultWorkspace(true);
    if (!ws.success) return { success: false, error: ws.error };
    const settingsPath = await settingsFilePath(ws.path as string);
    if (fs.existsSync(settingsPath)) {
      const data = await fsPromises.readFile(settingsPath, 'utf-8');
      return { success: true, settings: JSON.parse(data) };
    }
    return { success: true, settings: {} };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

// Saves run one after another, and each writes a temporary file and renames it over .settings.json.
// Two saves in flight (the settings store, the first-run setup, closing the page) can no longer interleave
// their bytes, and a crash in the middle leaves the old file whole.
export function saveSettings(settings: any): Promise<{ success: boolean; error?: string }> {
  const run = async (): Promise<{ success: boolean; error?: string }> => {
    try {
      const ws = await getDefaultWorkspace(true);
      if (!ws.success) return { success: false, error: ws.error };
      const settingsPath = await settingsFilePath(ws.path as string);
      await fsPromises.mkdir(path.dirname(settingsPath), { recursive: true });
      const tempPath = `${settingsPath}.tmp`;
      await fsPromises.writeFile(tempPath, JSON.stringify(settings, null, 2), 'utf-8');
      await fsPromises.rename(tempPath, settingsPath);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };
  return inSettingsChain(run);
}

