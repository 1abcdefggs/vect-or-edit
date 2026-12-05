import fs from 'node:fs/promises';
import path from 'node:path';
import { configDir } from './storageRoots';

const NAME = '.settings.json';
const exists = (p: string): Promise<boolean> => fs.access(p).then(() => true, () => false);

export const settingsTarget = (): string => path.join(configDir(), NAME);

/** The settings file to use. An old one in the workspace is copied, read back, then removed. */
export async function settingsFilePath(workspace: string): Promise<string> {
  const target = settingsTarget();
  const old = path.join(workspace, NAME);
  if (await exists(target) || !await exists(old)) return target;
  try {
    const data = await fs.readFile(old, 'utf-8');
    JSON.parse(data);
    await fs.mkdir(configDir(), { recursive: true });
    await fs.writeFile(`${target}.tmp`, data, 'utf-8');
    await fs.rename(`${target}.tmp`, target);
    if (await fs.readFile(target, 'utf-8') !== data) throw new Error('Copy differs');
  } catch (err) {
    console.warn('[Settings] Could not move the settings file, the old one stays in use:', err);
    await fs.rm(target, { force: true }).catch(() => {});
    return old;
  }
  await fs.rm(old, { force: true }).catch((err) => console.warn('[Settings] Old settings file left:', err));
  return target;
}
