import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A real temporary Documents folder stands in for the OS one, so nothing outside the temp directory is touched.
let documents = '';
let userData = '';
vi.mock('electron', () => ({
  dialog: {},
  app: { getPath: (name: string) => (name === 'documents' ? documents : userData) }
}));
vi.mock('../windowManager', () => ({ getMainWindow: () => null }));

const { getDefaultWorkspace, renameDefaultWorkspace, resetDefaultWorkspace, snapshotOpeningWorkspace, restoreDefaultWorkspace } = await import('../fileSystem');

describe('save folder (built-in name and rename)', () => {
  // Documents/VectOrFoldEr was the name before 0.3.25; nothing is carried over from it (no existing users to keep).
  beforeEach(() => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-ws-'));
    documents = path.join(root, 'Documents');
    userData = path.join(root, 'userData');
    fs.mkdirSync(documents);
    fs.mkdirSync(userData);
  });

  afterEach(() => {
    fs.rmSync(path.dirname(documents), { recursive: true, force: true });
  });

  it('uses Documents/voe-workspace on a fresh install', async () => {
    const ws = await getDefaultWorkspace(true);
    expect(ws.success).toBe(true);
    expect(ws.path).toBe(path.join(documents, 'voe-workspace'));
    expect(ws.isBuiltIn).toBe(true);
    expect(fs.existsSync(path.join(documents, 'voe-workspace'))).toBe(true);
  });

  it('does not look at the old VectOrFoldEr folder', async () => {
    fs.mkdirSync(path.join(documents, 'VectOrFoldEr'));
    const ws = await getDefaultWorkspace(true);
    expect(ws.path).toBe(path.join(documents, 'voe-workspace'));
  });

  it('keeps Documents/VectOrEdit when it exists and voe-workspace does not', async () => {
    const previous = path.join(documents, 'VectOrEdit');
    fs.mkdirSync(previous);
    fs.writeFileSync(path.join(previous, 'a.md'), 'a');
    const ws = await getDefaultWorkspace(true);
    expect(ws.path).toBe(previous);
    expect(ws.isBuiltIn).toBe(true);
    expect(fs.existsSync(path.join(documents, 'voe-workspace'))).toBe(false);
    expect(fs.readFileSync(path.join(previous, 'a.md'), 'utf8')).toBe('a');
  });

  it('uses voe-workspace when both folders exist', async () => {
    fs.mkdirSync(path.join(documents, 'VectOrEdit'));
    fs.mkdirSync(path.join(documents, 'voe-workspace'));
    const ws = await getDefaultWorkspace(true);
    expect(ws.path).toBe(path.join(documents, 'voe-workspace'));
  });

  it('renames in place: same location, new name, and a pointer is stored', async () => {
    const res = await renameDefaultWorkspace('MyNotes');
    expect(res.success).toBe(true);
    expect(res.path).toBe(path.join(documents, 'MyNotes'));
    expect(res.isBuiltIn).toBe(false);
    expect(fs.existsSync(path.join(documents, 'MyNotes'))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(userData, 'config', 'workspace-location.json'), 'utf8')).path).toBe(path.join(documents, 'MyNotes'));
  });

  it('refuses a name with a problem and stores nothing', async () => {
    const res = await renameDefaultWorkspace('a/b');
    expect(res).toEqual({ success: false, problem: 'chars' });
    expect(fs.existsSync(path.join(userData, 'config', 'workspace-location.json'))).toBe(false);
  });

  it('renaming back to the built-in name clears the pointer; reset also returns to the built-in folder', async () => {
    await renameDefaultWorkspace('MyNotes');
    const back = await renameDefaultWorkspace('voe-workspace');
    expect(back.isBuiltIn).toBe(true);
    expect(fs.existsSync(path.join(userData, 'config', 'workspace-location.json'))).toBe(false);

    await renameDefaultWorkspace('Other');
    const reset = await resetDefaultWorkspace();
    expect(reset.path).toBe(path.join(documents, 'voe-workspace'));
    expect(reset.isBuiltIn).toBe(true);
  });
});

describe('save folder restore (first-run setup cancel)', () => {
  beforeEach(() => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-ws-restore-'));
    documents = path.join(root, 'Documents');
    userData = path.join(root, 'userData');
    fs.mkdirSync(documents);
    fs.mkdirSync(userData);
  });

  afterEach(() => {
    fs.rmSync(path.dirname(documents), { recursive: true, force: true });
  });

  it('restores the choice held at snapshot time, and takes no path from the caller', async () => {
    await renameDefaultWorkspace('MyNotes');
    await snapshotOpeningWorkspace();
    await renameDefaultWorkspace('Changed');

    const res = await restoreDefaultWorkspace();
    expect(res.success).toBe(true);
    expect(res.path).toBe(path.join(documents, 'MyNotes'));
    expect(JSON.parse(fs.readFileSync(path.join(userData, 'config', 'workspace-location.json'), 'utf8')).path).toBe(path.join(documents, 'MyNotes'));
  });

  it('clears the pointer when the held choice was the built-in folder', async () => {
    await snapshotOpeningWorkspace();
    await renameDefaultWorkspace('Changed');

    const res = await restoreDefaultWorkspace();
    expect(res.isBuiltIn).toBe(true);
    expect(fs.existsSync(path.join(userData, 'config', 'workspace-location.json'))).toBe(false);
  });

  it('refuses to restore when no snapshot was taken, and stores nothing', async () => {
    const res = await restoreDefaultWorkspace();
    expect(res.success).toBe(false);
    expect(fs.existsSync(path.join(userData, 'config', 'workspace-location.json'))).toBe(false);
  });

  it('a snapshot is used once: a second restore is refused', async () => {
    await snapshotOpeningWorkspace();
    await restoreDefaultWorkspace();
    const again = await restoreDefaultWorkspace();
    expect(again.success).toBe(false);
  });
});
