import fs from 'node:fs/promises';
import path from 'node:path';
import { configDir } from './storageRoots';

/** config/model-cache.json: the Gemini model list last fetched. Kept out of .settings.json (see renderer modelCacheStore.js). */
const NAME = 'model-cache.json';
const file = (): string => path.join(configDir(), NAME);

/** The saved list, or null when there is no file or it cannot be read. */
export async function readModelCache(): Promise<unknown[] | null> {
  try {
    const data = JSON.parse(await fs.readFile(file(), 'utf-8'));
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

/** Saves the list through a temporary file, so a crash leaves the old file whole. */
export async function writeModelCache(list: unknown): Promise<{ success: boolean; error?: string }> {
  if (!Array.isArray(list)) return { success: false, error: 'not-a-list' };
  await fs.mkdir(configDir(), { recursive: true });
  const temp = `${file()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(list), 'utf-8');
  await fs.rename(temp, file());
  return { success: true };
}

export async function resetModelCache(): Promise<void> {
  await fs.rm(file(), { force: true });
}
