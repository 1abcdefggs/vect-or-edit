import { describe, it, expect } from 'vitest';
import { buildPathTree } from '../pathTree';

const p = (path: string) => ({ path });
const names = (nodes: ReturnType<typeof buildPathTree<{ path: string }>>['roots']): string[] => nodes.map((n) => n.segment);

describe('buildPathTree', () => {
  it('returns nothing for no places', () => {
    expect(buildPathTree([])).toEqual({ roots: [], loose: [] });
  });

  it('puts a place with an empty path apart', () => {
    const empty = p('');
    const { roots, loose } = buildPathTree([empty]);
    expect(roots).toEqual([]);
    expect(loose).toEqual([empty]);
  });

  it('starts at the drive root when it branches into siblings', () => {
    const { roots } = buildPathTree([p('C:\\vect\\a'), p('C:\\Users\\b')]);
    expect(names(roots)).toEqual(['C:\\']);
    expect(names(roots[0].children)).toEqual(['vect', 'Users']);
  });

  it('drops the single chain above the first branch and names the new start by its full path', () => {
    const { roots } = buildPathTree([p('C:\\Users\\me\\AppData\\x'), p('C:\\Users\\me\\AppData\\y')]);
    expect(roots).toHaveLength(1);
    expect(roots[0].segment).toBe('C:\\Users\\me\\AppData');
    expect(names(roots[0].children)).toEqual(['x', 'y']);
  });

  it('keeps every level below the start', () => {
    const { roots } = buildPathTree([p('C:\\a\\b\\c\\d'), p('C:\\a\\b\\e')]);
    expect(roots[0].segment).toBe('C:\\a\\b');
    expect(names(roots[0].children)).toEqual(['c', 'e']);
    expect(roots[0].children[0].children[0].segment).toBe('d');
  });

  it('stops the chain at a node that holds a place', () => {
    const top = p('C:\\a');
    const { roots } = buildPathTree([top, p('C:\\a\\b')]);
    expect(roots[0].segment).toBe('C:\\a');
    expect(roots[0].place).toBe(top);
    expect(names(roots[0].children)).toEqual(['b']);
  });

  it('starts a lone place at its own folder', () => {
    const only = p('C:\\a\\b');
    const { roots } = buildPathTree([only]);
    expect(roots).toHaveLength(1);
    expect(roots[0].segment).toBe('C:\\a\\b');
    expect(roots[0].place).toBe(only);
    expect(roots[0].children).toEqual([]);
  });

  it('trims each drive on its own', () => {
    const { roots } = buildPathTree([p('C:\\x\\a'), p('C:\\x\\b'), p('D:\\y\\z')]);
    expect(roots.map((r) => r.segment)).toEqual(['C:\\x', 'D:\\y\\z']);
  });

  it('accepts forward slashes and repeated separators', () => {
    const { roots } = buildPathTree([p('C:/a//b'), p('C:\\a\\c')]);
    expect(roots[0].segment).toBe('C:\\a');
    expect(names(roots[0].children)).toEqual(['b', 'c']);
  });
});
