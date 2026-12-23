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

import { askImportMode, checkKnowledgeItems, lockedFields, placeImportedFile, placeImportedFiles } from '../engine/dictionaryImport';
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

describe('placeImportedFile with a v3 separate-vectors dictionary', () => {
  const separate = (domain = 'fruit') => JSON.stringify({ kind: 'knowledge', schemaVersion: '3.0-separate-vectors', domain, embeddingProfiles: [], concepts: [] });
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => warn.mockRestore());

  it('copies kb_<domain>.safetensors next to the copied JSON, also under a new JSON name', async () => {
    const kb = write(path.join(root, 'src', 'my dict.json'), separate());
    write(path.join(root, 'src', 'kb_fruit.safetensors'), 'matrix');
    const created: string[] = [];
    const placed = await placeImportedFile(win, kb, 'knowledge', 'copy', ws, created);
    expect(placed).toBe(path.join(knowledgeDir(ws), 'my dict.json'));
    expect(fs.readFileSync(path.join(knowledgeDir(ws), 'kb_fruit.safetensors'), 'utf-8')).toBe('matrix');
    expect(created).toEqual([placed, path.join(knowledgeDir(ws), 'kb_fruit.safetensors')]);
  });

  it('copies the vector file when the JSON is already there and the vector file is not', async () => {
    const kb = write(path.join(root, 'src', 'kb_fruit.json'), separate());
    write(path.join(root, 'src', 'kb_fruit.safetensors'), 'matrix');
    const there = write(path.join(knowledgeDir(ws), 'kb_fruit.json'), separate());
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBe(there);
    expect(fs.readFileSync(path.join(knowledgeDir(ws), 'kb_fruit.safetensors'), 'utf-8')).toBe('matrix');
  });

  it('reuses an identical vector file and asks before reading in place when a different one is there', async () => {
    const kb = write(path.join(root, 'src', 'kb_fruit.json'), separate());
    write(path.join(root, 'src', 'kb_fruit.safetensors'), 'matrix');
    write(path.join(knowledgeDir(ws), 'kb_fruit.safetensors'), 'matrix');
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBe(path.join(knowledgeDir(ws), 'kb_fruit.json'));
    fs.rmSync(path.join(knowledgeDir(ws), 'kb_fruit.json'));
    fs.writeFileSync(path.join(knowledgeDir(ws), 'kb_fruit.safetensors'), 'other matrix');
    expect(showMessageBox).not.toHaveBeenCalled();
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBe(kb);
    showMessageBox.mockResolvedValueOnce({ response: 1 });
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBeNull();
    expect(fs.readdirSync(knowledgeDir(ws))).toEqual(['kb_fruit.safetensors']);
    expect(fs.readFileSync(path.join(knowledgeDir(ws), 'kb_fruit.safetensors'), 'utf-8')).toBe('other matrix');
    expect(warn).toHaveBeenCalled();
    expect(showMessageBox).toHaveBeenCalledTimes(2);
    expect(showMessageBox.mock.calls[0][1]).toMatchObject({ defaultId: 0, cancelId: 1 });
    // Every placeholder is filled, also one that the text names twice
    const { message, detail } = showMessageBox.mock.calls[0][1] as { message: string; detail: string };
    expect(`${message} ${detail}`).not.toMatch(/\{\w+\}/);
    expect(detail.split('kb_fruit.safetensors')).toHaveLength(3);
  });

  it('copies the JSON alone when the vector file is missing, and nothing more for other shapes', async () => {
    const kb = write(path.join(root, 'src', 'kb_fruit.json'), separate());
    await placeImportedFile(win, kb, 'knowledge', 'copy', ws);
    const v2 = write(path.join(root, 'src2', 'kb_fruit.json'), JSON.stringify({ schemaVersion: '2.0', domain: 'other', concepts: [] }));
    write(path.join(root, 'src2', 'kb_other.safetensors'), 'matrix');
    const inline = write(path.join(root, 'src2', 'kb_in.json'), JSON.stringify({ kind: 'knowledge', schemaVersion: '3.0', domain: 'other', embedding: {}, concepts: [] }));
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    await placeImportedFile(win, v2, 'knowledge', 'copy', ws);
    await placeImportedFile(win, inline, 'knowledge', 'copy', ws);
    expect(fs.readdirSync(knowledgeDir(ws)).sort()).toEqual(['kb_fruit (2).json', 'kb_fruit.json', 'kb_in.json']);
  });

  it('reads the dictionary in place when another dictionary in the collection would take the copied vectors', async () => {
    const kb = write(path.join(root, 'src', 'kb_fruit.json'), separate());
    write(path.join(root, 'src', 'kb_fruit.safetensors'), 'matrix');
    // Another dictionary of the same domain, without its vector file, under another name
    const other = write(path.join(knowledgeDir(ws), 'older fruit.json'), JSON.stringify({ kind: 'knowledge', schemaVersion: '3.0-separate-vectors', domain: 'fruit', embeddingProfiles: [{ profileId: 'x' }], concepts: [] }));
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBe(kb);
    expect(fs.readdirSync(knowledgeDir(ws))).toEqual([path.basename(other)]);
    expect(warn).toHaveBeenCalled();
    // An earlier copy of the same dictionary does not count as another one
    fs.rmSync(other);
    write(path.join(knowledgeDir(ws), 'copy of fruit.json'), separate());
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws)).toBe(path.join(knowledgeDir(ws), 'kb_fruit.json'));
    expect(fs.existsSync(path.join(knowledgeDir(ws), 'kb_fruit.safetensors'))).toBe(true);
  });

  it('takes the JSON copy back when a different vector file appears while the name clash is asked', async () => {
    const kb = write(path.join(root, 'src', 'kb_fruit.json'), separate());
    write(path.join(root, 'src', 'kb_fruit.safetensors'), 'matrix');
    write(path.join(knowledgeDir(ws), 'kb_fruit.json'), 'old text');
    showMessageBox.mockImplementationOnce(async () => {
      write(path.join(knowledgeDir(ws), 'kb_fruit.safetensors'), 'other matrix');
      return { response: 0 };
    });
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    const created: string[] = [];
    expect(await placeImportedFile(win, kb, 'knowledge', 'copy', ws, created)).toBe(kb);
    expect(created).toEqual([]);
    expect(fs.readdirSync(knowledgeDir(ws)).sort()).toEqual(['kb_fruit.json', 'kb_fruit.safetensors']);
    expect(fs.readFileSync(path.join(knowledgeDir(ws), 'kb_fruit.safetensors'), 'utf-8')).toBe('other matrix');
  });

  it('removes the copied vector file when the selection is cancelled', async () => {
    const kb = write(path.join(root, 'src', 'kb_fruit.json'), separate());
    write(path.join(root, 'src', 'kb_fruit.safetensors'), 'matrix');
    const clash = write(path.join(root, 'src', 'b.json'), 'new');
    write(path.join(knowledgeDir(ws), 'b.json'), 'old');
    showMessageBox.mockResolvedValueOnce({ response: 2 });
    expect(await placeImportedFiles(win, [{ source: kb, kind: 'knowledge' }, { source: clash, kind: 'knowledge' }], 'copy', ws)).toBeNull();
    expect(fs.readdirSync(knowledgeDir(ws))).toEqual(['b.json']);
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

describe('lockedFields', () => {
  it('adds nothing when no file waits', () => {
    expect(lockedFields([], 'copy')).toEqual({});
  });

  it('lists every waiting file and keeps the first in the single-file fields', () => {
    expect(lockedFields(['a.venc', 'b.venc'], 'copy')).toEqual({
      requiresPassword: true,
      filePath: 'a.venc',
      importMode: 'copy',
      locked: [{ filePath: 'a.venc', importMode: 'copy' }, { filePath: 'b.venc', importMode: 'copy' }]
    });
  });
});
