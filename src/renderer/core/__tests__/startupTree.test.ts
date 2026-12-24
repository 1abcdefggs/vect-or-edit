import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../i18n', () => ({ t: (key: string) => key }));
const { renderSaveLocationTree, renderStartupTree } = await import('../startupTree');

type Line = { className: string; textContent: string };

/** A <pre> and the two DOM calls the tree uses, with the status the main process reports */
function page(path: string) {
  const lines: Line[] = [];
  const pre = { replaceChildren: (...children: Line[]) => lines.splice(0, lines.length, ...children) };
  vi.stubGlobal('document', { getElementById: () => pre, createElement: () => ({ className: '', textContent: '' }) });
  const items = [{ key: 'workspace', path, exists: true }, { key: 'app', path: 'app', exists: false }];
  vi.stubGlobal('window', { engineAPI: { getStartupStatus: async () => ({ installMode: 'installed', items }) } });
  return { pre: pre as unknown as HTMLElement, lines };
}

afterEach(() => vi.unstubAllGlobals());

describe('startup tree', () => {
  it('draws the save folder of setup step 2 as text', async () => {
    const { pre, lines } = page('<b>ws</b>');
    await renderSaveLocationTree(pre);
    expect(lines).toEqual([{ className: 'startup-tree__line is-active', textContent: '\u2713 startup_tree_workspace  <b>ws</b>\n' }]);
  });

  it('draws every row of the start screen with its mark and indent', async () => {
    const { lines } = page('ws');
    await renderStartupTree();
    expect(lines).toHaveLength(13);
    expect(lines[2]).toEqual({ className: 'startup-tree__line is-active', textContent: '  \u00b7 startup_tree_app  app\n' });
    expect(lines[3].className).toBe('startup-tree__line is-idle');
  });
});
