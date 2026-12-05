/**
 * @api-source electron: dialog
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-05 (dialog module page; breaking changes read down to part of 23.0; skill electron-api)
 */
/**
 * Importing a dictionary: copy it into the workspace collection (default) or read it where it is.
 * A copy is a byte copy (a .venc stays encrypted) and never overwrites a file.
 */
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { dialog, type BrowserWindow } from 'electron';
import { mainT } from '../i18n';
import { guidelinesDir, knowledgeDir } from '../storageRoots';

export type ImportMode = 'copy' | 'reference';

export const isImportMode = (value: unknown): value is ImportMode => value === 'copy' || value === 'reference';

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

/** Walks "name.ext", "name (2).ext", ... up to the first free name; `same` is an earlier copy with the content of the source */
async function findTarget(dir: string, name: string, source: string): Promise<{ same?: string; free: string }> {
  const ext = path.extname(name);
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
    const [x, y] = await Promise.all([fsPromises.readFile(a), fsPromises.readFile(b)]);
    return x.equals(y);
  } catch {
    return false;
  }
}

/**
 * The path to load for one imported file; null when the user cancels at a name clash.
 * A file already at the target, or with the same content as the one there, is not copied again.
 */
export async function placeImportedFile(
  win: BrowserWindow,
  source: string,
  kind: 'profile' | 'knowledge',
  mode: ImportMode,
  workspace: string
): Promise<string | null> {
  if (mode === 'reference') return source;
  const dir = kind === 'profile' ? guidelinesDir(workspace) : knowledgeDir(workspace);
  const name = path.basename(source);
  let target = path.join(dir, name);
  if (path.relative(source, target) === '') return source;
  await fsPromises.mkdir(dir, { recursive: true });
  const { same, free } = await findTarget(dir, name, source);
  if (same) return same;
  if (free !== target) {
    const answer = await askNameClash(win, name, path.basename(free));
    if (answer === null) return null;
    if (answer === 'reference') return source;
    target = free;
  }
  await fsPromises.copyFile(source, target, fs.constants.COPYFILE_EXCL);
  return target;
}
