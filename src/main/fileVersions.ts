/**
 * The hash of each file as the editor last read or wrote it, so that a draft records the version its text started from,
 * not the version on disk when the first draft happens to be written.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';

const versions = new Map<string, string>();
const key = (filePath: string) => path.resolve(filePath).toLowerCase();

/** Files that could not be read at restore: no write without a dialog, even inside the save folder */
const blocked = new Set<string>();
export const blockDirectWrite = (filePath: string): void => void blocked.add(key(filePath));
export const isBlocked = (filePath: string): boolean => blocked.has(key(filePath));

export function moveVersion(from: string, to: string): void {
  const hash = versions.get(key(from));
  if (hash === undefined) return;
  versions.delete(key(from));
  versions.set(key(to), hash);
}

export const hashContent = (content: string | Buffer): string => createHash('sha256').update(content).digest('hex');

export function rememberVersion(filePath: string, content: string | Buffer): void {
  blocked.delete(key(filePath));
  versions.set(key(filePath), hashContent(content));
}

/** For a restored draft whose file still is the version it started from */
export function rememberHash(filePath: string, hash: string): void {
  versions.set(key(filePath), hash);
}

export const knownVersion = (filePath: string): string | undefined => versions.get(key(filePath));
