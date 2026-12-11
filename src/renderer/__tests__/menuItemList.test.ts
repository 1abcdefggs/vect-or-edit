import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { menuItemListMarkup } from '../ui/settings/settingsStaticMarkup';

const RENDERER = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(RENDERER, 'components', 'settingsModal.html'), 'utf8');

describe('menu items on the settings page', () => {
  it('lists each File menu item with its name and tip, and leaves out separators', () => {
    const markup = menuItemListMarkup('menuDropdownFile');
    expect(markup.match(/<li>/g)?.length).toBe(10);
    expect(markup.match(/<h5 /g)?.length).toBe(5);
    expect(markup).not.toContain('menu_file_close_all');
    expect(markup).toContain('data-i18n="menu_file_open_workspace"');
    expect(markup).toContain('data-i18n="tip_menu_open_workspace"');
  });

  it('gives an empty list for a menu that does not exist', () => {
    expect(menuItemListMarkup('menuDoesNotExist')).toBe('<ul class="desc-list menu-item-list"></ul>');
  });

  it('marks the menu rows that list their items, and only those', () => {
    const rows = [...html.matchAll(/data-menu-items="(\w+)"/g)].map((m) => m[1]);
    expect(rows).toEqual(['menuDropdownFile', 'menuDropdownEdit', 'menuDropdownView', 'menuDropdownWindow', 'menuDropdownHelp']);
  });

  it('puts the workspace settings link right after the Open Workspace item', () => {
    const markup = menuItemListMarkup('menuDropdownFile');
    expect(markup).toMatch(/<li><span data-i18n="menu_file_open_workspace"><\/span> — <span data-i18n="tip_menu_open_workspace"><\/span> <button[^>]*data-open-settings-card="grp_workspace_files"/);
    expect(html).not.toMatch(/data-menu-items="menuDropdownFile"[^>]*data-jump-/);
  });
});
