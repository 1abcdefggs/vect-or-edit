import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.join(os.tmpdir(), `sr06-${process.pid}`);
const appData = path.join(root, 'data');
const install = path.join(root, 'app');
const dialog = vi.hoisted(() => ({ showOpenDialog: vi.fn() }));
vi.mock('electron', () => ({
  app: { getPath: (name: string) => (name === 'exe' ? path.join(root, 'app', 'VectOrEdit.exe') : path.join(root, 'data')) },
  dialog
}));
vi.mock('../windowManager', () => ({ getMainWindow: () => ({}) }));
vi.mock('../i18n', () => ({ mainT: (key: string) => key }));

import {
  checkModelFolder, getModelFolderState, chooseModelFolder, useAppModelFolder, setListUserPlacedModels,
  modelFileSize, readModelFileChunk, beginModelFileWrite, writeModelFileChunk, endModelFileWrite, listModelIds,
  markModelFetched, removeStaleModelParts, resetModelStore, FETCHED_MARKER
} from '../embeddingModelStore';

const HUB = 'https://huggingface.co/';
const key = (model: string, file: string) => `${HUB}${model}/resolve/main/${file}`;
const modelsDir = path.join(appData, 'Vector', 'EmbeddingModels');
const userFolder = path.join(root, 'my-models');

async function writeFile(k: string, bytes: Uint8Array): Promise<boolean> {
  const id = await beginModelFileWrite(k);
  if (!id) return false;
  const ok = await writeModelFileChunk(id, bytes);
  return endModelFileWrite(id, ok);
}

function placeModel(dir: string, marker = false): void {
  fs.mkdirSync(path.join(dir, 'onnx'), { recursive: true });
  for (const file of ['config.json', 'tokenizer.json', 'tokenizer_config.json']) fs.writeFileSync(path.join(dir, file), '{}');
  fs.writeFileSync(path.join(dir, 'onnx', 'model_quantized.onnx'), 'x');
  if (marker) fs.writeFileSync(path.join(dir, FETCHED_MARKER), '');
}

describe('checkModelFolder (the refusal rule for the user model folder)', () => {
  beforeEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    for (const dir of [appData, install, userFolder, path.join(appData, 'inside')]) fs.mkdirSync(dir, { recursive: true });
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  const forbidden = { appData, install };

  it('accepts a folder outside the app data and the install folder', () => {
    expect(checkModelFolder(userFolder, forbidden)).toBeNull();
  });

  it('refuses the layer 2 root, a folder inside it, and the install folder', () => {
    expect(checkModelFolder(appData, forbidden)).toBe('inside-app-data');
    expect(checkModelFolder(path.join(appData, 'inside'), forbidden)).toBe('inside-app-data');
    expect(checkModelFolder(install, forbidden)).toBe('inside-app');
  });

  it('refuses a folder that holds the app data or the install folder (drive root, home, portable root)', () => {
    expect(checkModelFolder(root, forbidden)).toBe('inside-app-data');
    expect(checkModelFolder(path.parse(root).root, forbidden)).toBe('inside-app-data');
    expect(checkModelFolder(root, { appData: path.join(os.tmpdir(), 'elsewhere-none'), install })).toBe('inside-app');
  });

  it('refuses a relative path, a missing folder and a file', () => {
    expect(checkModelFolder('my-models', forbidden)).toBe('not-absolute');
    expect(checkModelFolder(path.join(root, 'none'), forbidden)).toBe('missing');
    fs.writeFileSync(path.join(root, 'file'), '');
    expect(checkModelFolder(path.join(root, 'file'), forbidden)).toBe('missing');
    expect(checkModelFolder(undefined, forbidden)).toBe('not-absolute');
  });

  it.runIf(process.platform === 'win32')('compares paths without case on Windows', () => {
    expect(checkModelFolder(path.join(appData, 'inside').toUpperCase(), forbidden)).toBe('inside-app-data');
  });
});

describe('model folder setting (path selection)', () => {
  beforeEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(userFolder, { recursive: true });
    fs.mkdirSync(path.join(appData, 'inside'), { recursive: true });
    dialog.showOpenDialog.mockReset();
  });

  it('uses <layer 2>/Vector/EmbeddingModels by default', () => {
    expect(getModelFolderState()).toMatchObject({ mode: 'app', path: modelsDir, appPath: modelsDir, listUserPlaced: false });
  });

  it('switches to a chosen folder and back; a refused or cancelled pick keeps the setting', async () => {
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path.join(appData, 'inside')] });
    expect(await chooseModelFolder()).toMatchObject({ mode: 'app', refused: 'inside-app-data' });

    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    expect(await chooseModelFolder()).toMatchObject({ mode: 'app', canceled: true });

    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [userFolder] });
    expect(await chooseModelFolder()).toMatchObject({ mode: 'custom', path: userFolder });
    expect(getModelFolderState().path).toBe(userFolder);

    expect(await useAppModelFolder()).toMatchObject({ mode: 'app', path: modelsDir });
    expect(fs.existsSync(userFolder)).toBe(true);
  });

  it('gives no root while the chosen folder is missing (no silent fallback to app data)', async () => {
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [userFolder] });
    await chooseModelFolder();
    fs.rmSync(userFolder, { recursive: true });
    expect(getModelFolderState()).toMatchObject({ mode: 'custom', problem: 'missing', exists: false });
    expect(await beginModelFileWrite(key('Xenova/m', 'config.json'))).toBeNull();
    expect(fs.existsSync(modelsDir)).toBe(false);
  });
});

describe('model files', () => {
  beforeEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(appData, { recursive: true });
  });

  it('writes through a temp file, then reads back by size and part', async () => {
    const k = key('Xenova/m', 'onnx/model_quantized.onnx');
    expect(await modelFileSize(k)).toBeNull();
    expect(await writeFile(k, new Uint8Array([1, 2, 3, 4, 5]))).toBe(true);
    const target = path.join(modelsDir, 'Xenova', 'm', 'onnx', 'model_quantized.onnx');
    expect(fs.readFileSync(target)).toEqual(Buffer.from([1, 2, 3, 4, 5]));
    expect(fs.readdirSync(path.dirname(target))).toEqual(['model_quantized.onnx']);
    expect(fs.existsSync(path.join(modelsDir, 'Xenova', 'm', FETCHED_MARKER))).toBe(true);
    expect(await modelFileSize(k)).toBe(5);
    expect(Array.from((await readModelFileChunk(k, 1, 3))!)).toEqual([2, 3, 4]);
  });

  it('removes the temp file when a write ends without success', async () => {
    const k = key('Xenova/m', 'config.json');
    const id = await beginModelFileWrite(k);
    await writeModelFileChunk(id, new Uint8Array([1]));
    expect(await endModelFileWrite(id, false)).toBe(false);
    expect(fs.readdirSync(path.join(modelsDir, 'Xenova', 'm'))).toEqual([]);
    expect(await endModelFileWrite(id, true)).toBe(false);
  });

  it('refuses keys that are not model files and odd chunk arguments', async () => {
    for (const bad of ['/models/Xenova/m/config.json', `${HUB}Xenova/m/resolve/main/../../x`, `${HUB}Xenova/m/resolve/dev/config.json`, 5]) {
      expect(await beginModelFileWrite(bad)).toBeNull();
      expect(await modelFileSize(bad)).toBeNull();
    }
    expect(await writeModelFileChunk('no-such-id', new Uint8Array([1]))).toBe(false);
    const id = await beginModelFileWrite(key('Xenova/m', 'config.json'));
    expect(await writeModelFileChunk(id, 'text')).toBe(false);
    expect(fs.readdirSync(path.join(modelsDir, 'Xenova', 'm'))).toEqual([]);
    expect(await readModelFileChunk(key('Xenova/m', 'config.json'), -1, 4)).toBeNull();
    expect(await readModelFileChunk(key('Xenova/m', 'config.json'), 0, 64 * 1024 * 1024)).toBeNull();
  });

  it('drops a write left idle (page reloaded mid-download) so new writes are not blocked', async () => {
    const start = Date.now();
    const ids = [];
    for (let i = 0; i < 8; i++) ids.push(await beginModelFileWrite(key('Xenova/m', `f${i}.json`), start));
    expect(ids.every(Boolean)).toBe(true);
    expect(await beginModelFileWrite(key('Xenova/m', 'more.json'), start)).toBeNull();
    const later = start + 6 * 60 * 1000;
    expect(await beginModelFileWrite(key('Xenova/m', 'more.json'), later)).not.toBeNull();
    expect(fs.readdirSync(path.join(modelsDir, 'Xenova', 'm'))).toHaveLength(1);
    expect(await writeModelFileChunk(ids[0], new Uint8Array([1]))).toBe(false);
  });

  it('refuses a key whose folder is a link leading outside the root', async () => {
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside, { recursive: true });
    fs.mkdirSync(modelsDir, { recursive: true });
    fs.symlinkSync(outside, path.join(modelsDir, 'Evil'), 'junction');
    expect(await beginModelFileWrite(key('Evil/m', 'config.json'))).toBeNull();
    expect(await modelFileSize(key('Evil/m', 'config.json'))).toBeNull();
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it('removes unfinished temp files only', async () => {
    const dir = path.join(modelsDir, 'Xenova', 'm');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'config.json.abc.vect-part'), '');
    fs.writeFileSync(path.join(dir, 'config.json'), '{}');
    const live = await beginModelFileWrite(key('Xenova/m', 'tokenizer.json'));
    await removeStaleModelParts();
    expect(fs.readdirSync(dir).filter((n) => !n.startsWith('tokenizer.json.'))).toEqual(['config.json']);
    expect(fs.readdirSync(dir).some((n) => n.startsWith('tokenizer.json.'))).toBe(true);
    await endModelFileWrite(live, false);
  });
});

describe('listModelIds', () => {
  beforeEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(userFolder, { recursive: true });
    fs.mkdirSync(appData, { recursive: true });
  });

  it('lists only models that hold every file the worker loads', async () => {
    placeModel(path.join(modelsDir, 'Xenova', 'a'));
    placeModel(path.join(modelsDir, 'Xenova', 'fp32-only'));
    fs.renameSync(path.join(modelsDir, 'Xenova', 'fp32-only', 'onnx', 'model_quantized.onnx'), path.join(modelsDir, 'Xenova', 'fp32-only', 'onnx', 'model.onnx'));
    placeModel(path.join(modelsDir, 'Xenova', 'no-tokenizer'));
    fs.rmSync(path.join(modelsDir, 'Xenova', 'no-tokenizer', 'tokenizer.json'));
    expect(await listModelIds()).toEqual(['Xenova/a']);
  });

  it('in a user folder, lists models the user placed only when allowed', async () => {
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [userFolder] });
    await chooseModelFolder();
    placeModel(path.join(userFolder, 'Xenova', 'fetched'), true);
    placeModel(path.join(userFolder, 'Xenova', 'placed'));
    expect(await listModelIds()).toEqual(['Xenova/fetched']);
    await setListUserPlacedModels(true);
    expect(await listModelIds()).toEqual(['Xenova/fetched', 'Xenova/placed']);
    await setListUserPlacedModels(false);
    expect(await markModelFetched('Xenova/placed')).toBe(true);
    expect(await listModelIds()).toEqual(['Xenova/fetched', 'Xenova/placed']);
    expect(await markModelFetched('../x')).toBe(false);
  });

  it('a full reset removes app data models and the choice, never the user folder', async () => {
    placeModel(path.join(modelsDir, 'Xenova', 'a'));
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [userFolder] });
    await chooseModelFolder();
    placeModel(path.join(userFolder, 'Xenova', 'b'), true);
    await resetModelStore();
    expect(fs.existsSync(modelsDir)).toBe(false);
    expect(getModelFolderState().mode).toBe('app');
    expect(fs.existsSync(path.join(userFolder, 'Xenova', 'b', 'config.json'))).toBe(true);
  });
});
