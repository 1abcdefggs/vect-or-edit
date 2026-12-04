import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { saveStartDir } from '../saveStartDir';

describe('saveStartDir', () => {
  const ws = path.resolve('/home/user/Documents/VectOrEdit');
  const all = () => true;

  it('starts in the folder of the document, inside or outside the save folder', () => {
    expect(saveStartDir(path.join(ws, 'notes', 'a.md'), ws, all)).toBe(path.join(ws, 'notes'));
    const other = path.resolve(ws, '..', 'other');
    expect(saveStartDir(path.join(other, 'a.md'), ws, all)).toBe(other);
  });

  it('starts in the save folder for an unnamed document', () => {
    expect(saveStartDir(undefined, ws, all)).toBe(ws);
    expect(saveStartDir('untitled.md', ws, all)).toBe(ws);
  });

  it('falls back to the save folder, then to nothing, when a folder is missing', () => {
    const gone = path.resolve('/gone/a.md');
    expect(saveStartDir(gone, ws, (dir) => dir === ws)).toBe(ws);
    expect(saveStartDir(gone, ws, () => false)).toBeUndefined();
  });
});
