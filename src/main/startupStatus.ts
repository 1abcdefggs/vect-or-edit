/**
 * What the start screen shows: which install is running and which app folders exist.
 * Only checks that the paths exist; nothing is created or changed here.
 */
import { installMode } from './storageRoots';
import { listStoragePlaces } from './storagePlaces';

export type StartupItemKey = 'app' | 'userData' | 'config' | 'secrets' | 'logs' | 'fonts' | 'data' | 'notes' | 'workspace' | 'settings';

export interface StartupItem {
  key: StartupItemKey;
  path: string;
  exists: boolean;
}

export interface StartupStatus {
  /** 'portable' for the App/Data folder layout or electron-builder's portable launcher (storageRoots.ts) */
  installMode: 'installed' | 'portable';
  items: StartupItem[];
}

const STARTUP_KEYS: readonly StartupItemKey[] = ['app', 'userData', 'config', 'secrets', 'logs', 'fonts', 'data', 'notes', 'workspace', 'settings'];

export async function getStartupStatus(): Promise<StartupStatus> {
  const places = await listStoragePlaces();
  return {
    installMode: installMode(),
    items: STARTUP_KEYS.map((key) => {
      const place = places.find((p) => p.key === key)!;
      return { key, path: place.path, exists: place.exists };
    }),
  };
}
