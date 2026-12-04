import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listTopFiles, moveTopFiles, readAnswer, writeAnswer, chooseFolderName, recordMoves, findMovedCopies } from '../workspaceMigration';

describe('workspace migration', () => {
  let root = '';
  let ws = '';
  const put = (rel: string, text = rel) => {
    const file = path.join(ws, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const read = (rel: string) => fs.readFileSync(path.join(ws, rel), 'utf-8');

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-migrate-'));
    ws = path.join(root, 'ws');
    fs.mkdirSync(ws);
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('lists documents and other files, leaving settings, dot files and folders out', async () => {
    ['a.md', 'b.MARKDOWN', 'c.txt', 'd.json', '.settings.json', '.settings.json.tmp', '.git/x.md', 'work/e.md'].forEach((f) => put(f));
    expect(await listTopFiles(ws)).toEqual({ documents: ['a.md', 'b.MARKDOWN', 'c.txt'], others: ['d.json'] });
  });

  it('moves only the confirmed files', async () => {
    ['a.md', 'd.json', 'e.png', '.settings.json'].forEach((f) => put(f));
    put('late.md');
    const result = await moveTopFiles(ws, 'Earlier', ['a.md', 'd.json', '.settings.json', '../outside']);
    expect(result.moved.map((m) => path.basename(m.to))).toEqual(['a.md', 'd.json']);
    expect(result.failed).toEqual([]);
    expect(read('Earlier/a.md')).toBe('a.md');
    expect(fs.readdirSync(ws).sort()).toEqual(['.settings.json', 'Earlier', 'e.png', 'late.md']);
  });

  it('never overwrites on a name clash', async () => {
    put('a.md', 'new');
    put('Earlier/a.md', 'old');
    const result = await moveTopFiles(ws, 'Earlier', ['a.md']);
    expect(read('Earlier/a.md')).toBe('old');
    expect(read('Earlier/a (2).md')).toBe('new');
    expect(result.moved[0].to).toBe(path.join(ws, 'Earlier', 'a (2).md'));
  });

  it('steps around a file that has the folder name', async () => {
    put('Earlier', 'a file');
    put('a.md');
    const result = await moveTopFiles(ws, 'Earlier', ['a.md']);
    expect(result.folder).toBe(path.join(ws, 'Earlier (2)'));
    expect(read('Earlier')).toBe('a file');
  });

  it('reuses a folder made under the other language', () => {
    expect(chooseFolderName(ws, ['Earlier', 'Other'])).toBe('Earlier');
    fs.mkdirSync(path.join(ws, 'Other'));
    expect(chooseFolderName(ws, ['Earlier', 'Other'])).toBe('Other');
  });

  it('finds the moved copy of a missing path, and leaves an existing path alone', async () => {
    const record = path.join(root, 'config', 'workspace-moves.json');
    put('a.md');
    put('b.md');
    const { moved } = await moveTopFiles(ws, 'Earlier', ['a.md', 'b.md']);
    await recordMoves(record, moved);
    put('b.md', 'written again');
    const asked = ['a.md', 'b.md', 'never.md'].map((n) => path.join(ws, n));
    expect(await findMovedCopies(record, asked)).toEqual([{ from: asked[0], to: path.join(ws, 'Earlier', 'a.md') }]);
  });

  it('remembers a declined offer per workspace', async () => {
    const state = path.join(root, 'config', 'workspace-migration.json');
    expect(await readAnswer(state, ws)).toBeNull();
    await writeAnswer(state, ws, 'declined');
    expect(await readAnswer(state, ws)).toBe('declined');
    expect(await readAnswer(state, path.join(root, 'other'))).toBeNull();
  });
});
