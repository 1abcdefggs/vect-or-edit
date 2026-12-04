import path from 'node:path';

/**
 * Where the save dialog starts: the document's own folder, else the save folder. A folder that does not exist is
 * skipped. An unnamed document has no folder of its own.
 */
export function saveStartDir(
  documentPath: string | undefined,
  workspace: string | undefined,
  exists: (dir: string) => boolean
): string | undefined {
  const documentDir = documentPath && path.isAbsolute(documentPath) ? path.dirname(path.resolve(documentPath)) : undefined;
  return [documentDir, workspace].find((dir): dir is string => !!dir && exists(dir));
}
