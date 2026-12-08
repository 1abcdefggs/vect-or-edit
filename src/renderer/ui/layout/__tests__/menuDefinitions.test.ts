import { describe, it, expect } from 'vitest';
import { MENU_DROPDOWNS } from '../menuDefinitions';

describe('menu dropdown definitions', () => {
  const items = Object.values(MENU_DROPDOWNS).flat().filter((item) => !('separator' in item)) as Array<{ id: string; command: string }>;

  it('every item has a unique id and a command', () => {
    const ids = items.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    items.forEach((item) => expect(item.command).toMatch(/^\w+\.\w+$/));
  });

  it('File menu starts with the workspace and indents only the two file items under it', () => {
    const file = MENU_DROPDOWNS.menuDropdownFile as Array<{ id?: string; indent?: number }>;
    expect(file[0].id).toBe('menuItemOpenWorkspace');
    const indented = file.filter((item) => item.indent).map((item) => item.id);
    expect(indented).toEqual(['menuItemNewFile', 'menuItemOpenFile']);
  });
});
