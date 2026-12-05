import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const showMessageBox = vi.fn();
vi.mock('electron', () => ({
  app: { getLocale: () => 'en', getPath: () => os.tmpdir() },
  dialog: { showMessageBox: (...args: unknown[]) => showMessageBox(...args) }
}));
vi.mock('../engine/rustEngine', () => ({ getEngine: () => null, getVault: () => null }));

import { askImportMode, checkKnowledgeItems, placeImportedFile, placeImportedFiles } from '../engine/dictionaryImport';
import { resolveProfilePathForKb } from '../engine/knowledgeManager';
import { guidelinesDir, knowledgeDir } from '../storageRoots';

const win = {} as any;
let root: string;
let ws: string;

function write(file: string, text: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'dict-import-'));
  ws = path.join(root, 'ws');
  showMessageBox.mockReset();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('askImportMode', () => {
  it('offers copy by default and maps the buttons', async () => {
    for (const [response, mode] of [[0, 'copy'], [1, 'reference'], [2, null]] as const) {
      showMessageBox.mockResolvedValueOnce({ response });
      expect(await askImportMode(win)).toBe(mode);
    }
    expect(showMessageBox.mock.calls[0][1]).toMatchObject({ defaultId: 0, cancelId: 2 });
  });
});

describe('placeImportedFile', () => {
  it('copies knowledge and guidelines to their folders, byte for byte', async () => {
    const kb = write(path.join(root, 'src', 'a.venc'), 'cipher');
    const guide = write(path.join(root, 'src', 'g.json'), '{}');
    const placed = await placeImportedFile(win, kb, 'knowledge', 'copy', ws);
    expect(placed).toBe(path.join(knowledgeDir(ws), 'a.venc'));
    expect(fs.readFileSync(placed as string, 'utf-8')).toBe('cipher');
    expect(await placeImportedFile(win, guide, 'profile', 'copy', ws)).toBe(path.join(guidelinesDir(ws), 'g.json'));
    expect(showMessageBox).not.toHaveBeenCalled();
  });

  it('keeps the original path for a reference and writes nothing', async () => {
    const kb = write(path.join(root, 'src', 'a.json'), '1');
    expect(await placeImportedFile(win, kb, 'knowledge', 'reference', ws)).toBe(kb);
    expect(fs.existsSync(ws)).toBe(false);
  });

  it('reuses an identical file without asking', async () => {
    const kb = write(path.join(root, 'src', 'a.json'), '1');
    const there = write(path.join(knowledgeDir(ws), 'a.json'), '1');
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBe(there);
    expect(await placeImportedFile(win, there, 'knowledge', 'copy', ws)).toBe(there);
    expect(showMessageBox).not.toHaveBeenCalled();
  });

  it('asks on a name clash and never overwrites', async () => {
    const kb = write(path.join(root, 'src', 'a.json'), 'new');
    const there = write(path.join(knowledgeDir(ws), 'a.json'), 'old');
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBe(path.join(knowledgeDir(ws), 'a (2).json'));
    // The same new content again: the earlier renamed copy is reused
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBe(path.join(knowledgeDir(ws), 'a (2).json'));
    expect(showMessageBox).toHaveBeenCalledTimes(1);
    fs.writeFileSync(kb, 'newer');
    showMessageBox.mockResolvedValueOnce({ response: 1 });
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBe(kb);
    showMessageBox.mockResolvedValueOnce({ response: 2 });
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBeNull();
    expect(fs.readFileSync(there, 'utf-8')).toBe('old');
    expect(fs.readdirSync(knowledgeDir(ws)).sort()).toEqual(['a (2).json', 'a.json']);
  });
});

describe('checkKnowledgeItems', () => {
  it('accepts vectors or text only, and names why other files are refused', () => {
    expect(checkKnowledgeItems('a', [{ vector: [1] }], 0, false)).toBeNull();
    expect(checkKnowledgeItems('a', [{}], 0, true)).toBeNull();
    expect(checkKnowledgeItems('a', [{}], 0, false)?.errorCode).toBe('error_slot_no_vector');
    expect(checkKnowledgeItems('a', [], 2, false)?.errorCode).toBe('error_slot_no_vector');
    expect(checkKnowledgeItems('a', [], 0, false)?.errorCode).toBe('error_slot_empty');
  });
});

describe('placeImportedFiles', () => {
  const files = () => ['a.json', 'b.json'].map((n) => ({ source: write(path.join(root, 'src', n), `new ${n}`), kind: 'knowledge' as const }));

  it('removes its own copies when a later file is cancelled', async () => {
    write(path.join(knowledgeDir(ws), 'b.json'), 'old');
    showMessageBox.mockResolvedValueOnce({ response: 2 });
    expect(await placeImportedFiles(win, files(), 'copy', ws)).toBeNull();
    expect(fs.readdirSync(knowledgeDir(ws))).toEqual(['b.json']);
  });

  it('removes its own copies when a later copy fails, and keeps the originals', async () => {
    const [a, b] = files();
    fs.rmSync(b.source);
    await expect(placeImportedFiles(win, [a, b], 'copy', ws)).rejects.toThrow();
    expect(fs.readdirSync(knowledgeDir(ws))).toEqual([]);
    expect(fs.existsSync(a.source)).toBe(true);
  });

  it('returns every target when all are placed', async () => {
    const placed = await placeImportedFiles(win, files(), 'copy', ws);
    expect(placed?.map((p) => path.basename(p.target))).toEqual(['a.json', 'b.json']);
  });
});

describe('guideline lookup order', () => {
  it('ignores generic names in the shared Guidelines folder', () => {
    const kb = write(path.join(root, 'src', 'kb_y.json'), '[]');
    write(path.join(guidelinesDir(ws), 'profile.json'), '{}');
    expect(resolveProfilePathForKb(kb, [guidelinesDir(ws)])).toBeNull();
  });

  it('looks next to the knowledge file first, then in the Guidelines folder', () => {
    const kb = write(path.join(root, 'src', 'kb_x_knowledge_base.json'), '[]');
    const inCollection = write(path.join(guidelinesDir(ws), 'guideline_x.json'), '{}');
    expect(resolveProfilePathForKb(kb, [guidelinesDir(ws)])).toBe(inCollection);
    const renamed = path.join(knowledgeDir(ws), 'kb_x_knowledge_base (2).json');
    expect(resolveProfilePathForKb(renamed, [guidelinesDir(ws)], kb)).toBe(inCollection);
    const beside = write(path.join(root, 'src', 'profile.json'), '{}');
    expect(resolveProfilePathForKb(kb, [guidelinesDir(ws)])).toBe(beside);
  });
});
