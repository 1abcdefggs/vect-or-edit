import { describe, it, expect } from 'vitest';
import { remapMovedPaths } from '../movedPaths';

function memoryStorage(entries: Record<string, string>): Storage {
  const map = new Map(Object.entries(entries));
  return {
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => map.clear()
  };
}

describe('remapMovedPaths', () => {
  it('points tabs and drafts at the new place and leaves the rest alone', () => {
    const moved = [{ from: 'C:\\ws\\a.md', to: 'C:\\ws\\Earlier\\a.md' }];
    const tabs = [{ filePath: 'c:\\WS/a.md' }, { filePath: 'C:\\other\\a.md' }, { filePath: null }];
    const storage = memoryStorage({
      autosave_1: JSON.stringify({ filePath: 'C:\\ws\\a.md', content: 'x' }),
      autosave_delay: '1500',
      other: 'C:\\ws\\a.md'
    });
    remapMovedPaths(moved, tabs, storage);
    expect(tabs.map((t) => t.filePath)).toEqual(['C:\\ws\\Earlier\\a.md', 'C:\\other\\a.md', null]);
    expect(JSON.parse(storage.getItem('autosave_1') as string)).toEqual({ filePath: 'C:\\ws\\Earlier\\a.md', content: 'x' });
    expect(storage.getItem('autosave_delay')).toBe('1500');
    expect(storage.getItem('other')).toBe('C:\\ws\\a.md');
  });

  it('renames the tab when a name clash renamed the file', () => {
    const tabs = [{ filePath: 'C:\\ws\\a.md', title: 'a.md' }];
    remapMovedPaths([{ from: 'C:\\ws\\a.md', to: 'C:\\ws\\Earlier\\a (2).md' }], tabs);
    expect(tabs[0]).toEqual({ filePath: 'C:\\ws\\Earlier\\a (2).md', title: 'a (2).md' });
  });
});
