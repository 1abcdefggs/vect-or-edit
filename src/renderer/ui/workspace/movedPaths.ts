/** Rewrites stored references to moved files (open tabs and drafts). */
export interface MovedFile {
  from: string;
  to: string;
}

/** Windows paths ignore case, and the renderer may have joined them with either separator */
const key = (p: string): string => p.replace(/\//g, '\\').toLowerCase();

const baseName = (p: string): string => p.split(/[\\/]/).pop() as string;

export type StoredFile = { filePath?: string | null; title?: string };

/** The new path, and the new title when a name clash renamed the file */
function relocate(item: StoredFile, to: string): void {
  if (baseName(item.filePath as string).toLowerCase() !== baseName(to).toLowerCase()) item.title = baseName(to);
  item.filePath = to;
}

/** A function that repoints one stored item and says whether it did */
export function movedFileRemapper(moved: MovedFile[]): (item: StoredFile) => boolean {
  const targets = new Map(moved.map((m) => [key(m.from), m.to]));
  return (item) => {
    const to = typeof item.filePath === 'string' ? targets.get(key(item.filePath)) : undefined;
    if (to) relocate(item, to);
    return Boolean(to);
  };
}

export function remapMovedPaths(moved: MovedFile[], tabs: StoredFile[], storage?: Storage): void {
  const targets = new Map(moved.map((m) => [key(m.from), m.to]));
  const target = (p: unknown): string | undefined => (typeof p === 'string' ? targets.get(key(p)) : undefined);

  for (const tab of tabs) {
    const to = target(tab.filePath);
    if (to) relocate(tab, to);
  }

  if (!storage) return;
  const draftKeys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k): k is string => !!k?.startsWith('autosave_'));
  for (const draftKey of draftKeys) {
    try {
      const draft = JSON.parse(storage.getItem(draftKey) as string);
      const to = target(draft?.filePath);
      if (to) {
        relocate(draft, to);
        storage.setItem(draftKey, JSON.stringify(draft));
      }
    } catch {
      // Not a draft entry (the autosave settings share the prefix)
    }
  }
}
