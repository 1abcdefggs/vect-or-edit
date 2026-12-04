/**
 * Moves files left at the top of the workspace into one working folder (ADR-13: the top holds working folders and
 * Vector). Documents all move; other files move only when the user picked them. Nothing is deleted or overwritten.
 * .settings.json, other dot files and every folder are never touched.
 */
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';

const DOCUMENT_EXTENSIONS = new Set(['.md', '.markdown', '.txt']);

export interface TopFiles {
  documents: string[];
  others: string[];
}

export interface MoveResult {
  folder: string;
  moved: Array<{ from: string; to: string }>;
  failed: string[];
}

export type MigrationAnswer = 'done' | 'declined';

export async function listTopFiles(workspace: string): Promise<TopFiles> {
  const result: TopFiles = { documents: [], others: [] };
  let entries: fs.Dirent[];
  try {
    entries = await fsPromises.readdir(workspace, { withFileTypes: true });
  } catch {
    return result;
  }
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    const isDocument = DOCUMENT_EXTENSIONS.has(path.extname(entry.name).toLowerCase());
    (isDocument ? result.documents : result.others).push(entry.name);
  }
  result.documents.sort();
  result.others.sort();
  return result;
}

/** `name`, or `name (2)`, `name (3)`... : the first one `taken` does not refuse */
function freeName(dir: string, name: string, taken: (candidate: string) => boolean): string {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let candidate = path.join(dir, name);
  for (let i = 2; taken(candidate); i++) candidate = path.join(dir, `${stem} (${i})${ext}`);
  return candidate;
}

/** The first candidate that is already a folder (it may carry the name of another language), else the first one */
export function chooseFolderName(workspace: string, candidates: string[]): string {
  const isFolder = (name: string) => {
    try {
      return fs.statSync(path.join(workspace, name)).isDirectory();
    } catch {
      return false;
    }
  };
  return candidates.find(isFolder) ?? candidates[0];
}

/** Moves only the files the user was shown and confirmed; names that are not at the top are ignored. */
export async function moveTopFiles(workspace: string, folderName: string, confirmed: string[]): Promise<MoveResult> {
  const { documents, others } = await listTopFiles(workspace);
  const names = [...documents, ...others].filter((name) => confirmed.includes(name));
  // An existing folder of this name is reused; a file of this name is stepped around
  const folder = freeName(workspace, folderName, (p) => fs.existsSync(p) && !fs.statSync(p).isDirectory());
  const result: MoveResult = { folder, moved: [], failed: [] };
  if (names.length === 0) return result;
  await fsPromises.mkdir(folder, { recursive: true });
  for (const name of names) {
    const from = path.join(workspace, name);
    // rename replaces an existing file, so the target name is checked first
    const to = freeName(folder, name, (p) => fs.existsSync(p));
    try {
      await fsPromises.rename(from, to);
      result.moved.push({ from, to });
    } catch (err) {
      console.warn('[Migration] Could not move a file:', name, err);
      result.failed.push(name);
    }
  }
  return result;
}

/** The answers are kept per workspace, so another save folder is asked about on its own. */
async function readAnswers(stateFile: string): Promise<Record<string, MigrationAnswer>> {
  try {
    const data = JSON.parse(await fsPromises.readFile(stateFile, 'utf-8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

const answerKey = (workspace: string): string => path.resolve(workspace).toLowerCase();

export async function readAnswer(stateFile: string, workspace: string): Promise<MigrationAnswer | null> {
  return (await readAnswers(stateFile))[answerKey(workspace)] ?? null;
}

export async function writeAnswer(stateFile: string, workspace: string, answer: MigrationAnswer): Promise<void> {
  const answers = await readAnswers(stateFile);
  answers[answerKey(workspace)] = answer;
  await fsPromises.mkdir(path.dirname(stateFile), { recursive: true });
  await fsPromises.writeFile(stateFile, JSON.stringify(answers, null, 2), 'utf-8');
}

export type MovedFile = MoveResult['moved'][number];

async function readMoves(recordFile: string): Promise<MovedFile[]> {
  try {
    const data = JSON.parse(await fsPromises.readFile(recordFile, 'utf-8'));
    return Array.isArray(data) ? data.filter((m) => typeof m?.from === 'string' && typeof m?.to === 'string') : [];
  } catch {
    return [];
  }
}

/** Keeps where each file went, for stored paths that are read later (workspace bundles). */
export async function recordMoves(recordFile: string, moved: MovedFile[]): Promise<void> {
  if (moved.length === 0) return;
  const all = [...(await readMoves(recordFile)), ...moved];
  await fsPromises.mkdir(path.dirname(recordFile), { recursive: true });
  await fsPromises.writeFile(recordFile, JSON.stringify(all, null, 2), 'utf-8');
}

/** The moved copy of each path that no longer exists. A path with a file on it is left alone. */
export async function findMovedCopies(recordFile: string, paths: string[]): Promise<MovedFile[]> {
  const moves = await readMoves(recordFile);
  const found: MovedFile[] = [];
  for (const from of paths) {
    if (fs.existsSync(from)) continue;
    // The latest move of a path wins
    const move = [...moves].reverse().find((m) => answerKey(m.from) === answerKey(from) && fs.existsSync(m.to));
    if (move) found.push({ from, to: move.to });
  }
  return found;
}
