import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dir = '';
vi.mock('../storageRoots', () => ({ draftsDir: () => dir }));
vi.mock('electron', () => ({
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (text: string) => Buffer.from(`enc:${Buffer.from(text).toString('base64')}`),
    decryptStringAsync: async (data: Buffer) => {
      const text = data.toString();
      if (!text.startsWith('enc:')) throw new Error('cannot decrypt');
      return { result: Buffer.from(text.slice(4), 'base64').toString(), shouldReEncrypt: false };
    }
  }
}));

import { deleteDraft, listDrafts, putDraft, readDrafts, remapDraftPaths } from '../draftStore';
import { rememberVersion } from '../fileVersions';

const draft = (seq: number, extra = {}) => ({ tabId: 'tab_1', title: 'a.md', content: 'secret', filePath: null, seq, ...extra });
const file = () => path.join(dir, 'tab_1.json');

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drafts-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('draftStore (main)', () => {
  it('stores the text encrypted and lists it without the text', async () => {
    expect((await putDraft(draft(1))).ok).toBe(true);
    expect(fs.readFileSync(file(), 'utf-8')).not.toContain('secret');
    const { drafts, unreadable } = await listDrafts();
    expect(unreadable).toBe(0);
    expect(drafts[0]).toMatchObject({ tabId: 'tab_1', title: 'a.md', seq: 1 });
    expect(drafts[0]).not.toHaveProperty('content');
  });

  it('ignores an older put and deletes only the matching seq', async () => {
    await putDraft(draft(2));
    await putDraft(draft(1, { title: 'old.md' }));
    expect((await listDrafts()).drafts[0].title).toBe('a.md');
    expect((await deleteDraft('tab_1', 1)).ok).toBe(false);
    expect((await deleteDraft('tab_1', 2)).ok).toBe(true);
    expect(fs.existsSync(file())).toBe(false);
  });

  it('reads drafts back and marks a changed or missing file', async () => {
    const source = path.join(dir, 'a.md');
    fs.writeFileSync(source, 'one');
    rememberVersion(source, 'one');
    await putDraft(draft(1, { filePath: source }), () => true);
    expect((await readDrafts())[0]).toMatchObject({ content: 'secret', approved: true, changedOnDisk: null, state: 'editing' });
    fs.writeFileSync(source, 'two');
    expect((await readDrafts())[0].changedOnDisk?.toString()).toBe('two');
    fs.rmSync(source);
    expect((await readDrafts())[0].state).toBe('missing');
  });

  it('takes the version the editor read, not the one on disk at the first draft', async () => {
    const source = path.join(dir, 'b.md');
    fs.writeFileSync(source, 'opened');
    rememberVersion(source, 'opened');
    fs.writeFileSync(source, 'changed outside');
    await putDraft(draft(1, { filePath: source }));
    expect((await readDrafts())[0].changedOnDisk?.toString()).toBe('changed outside');
  });

  it('keeps one draft per file and renames drafts of the earlier format without losing text', async () => {
    const source = path.join(dir, 'c.md');
    fs.writeFileSync(source, 'x');
    rememberVersion(source, 'x');
    const first = await putDraft(draft(1, { filePath: source }));
    const second = await putDraft(draft(2, { tabId: 'tab_2', filePath: source.toUpperCase(), content: 'newer' }));
    expect(second.id).toBe(first.id);
    fs.renameSync(path.join(dir, `${first.id}.json`), path.join(dir, 'tab_2.json'));
    const found = await readDrafts();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: first.id, content: 'newer' });
  });

  it('sets a conflicting draft aside so a new draft of the file cannot replace it', async () => {
    const source = path.join(dir, 'held.md');
    fs.writeFileSync(source, 'two');
    rememberVersion(source, 'one');
    await putDraft(draft(1, { filePath: source }));
    const [held] = await readDrafts();
    expect(held.state).toBe('held');
    await putDraft(draft(2, { tabId: 'tab_2', filePath: source, content: 'new' }));
    expect((await readDrafts()).map((d) => d.content).sort()).toEqual(['new', 'secret']);
  });

  it('refuses a tab id that would leave the folder', async () => {
    expect((await putDraft(draft(1, { tabId: '../x' }))).ok).toBe(false);
  });

  it('counts a draft that cannot be decrypted and keeps its file', async () => {
    fs.writeFileSync(file(), JSON.stringify({ seq: 1, data: Buffer.from('other').toString('base64') }));
    expect(await listDrafts()).toEqual({ drafts: [], unreadable: 1 });
    expect(fs.existsSync(file())).toBe(true);
  });

  it('moves an unreadable draft aside instead of overwriting it', async () => {
    fs.writeFileSync(file(), JSON.stringify({ seq: 99, data: Buffer.from('other').toString('base64') }));
    expect((await putDraft(draft(1))).ok).toBe(true);
    expect(await listDrafts()).toMatchObject({ unreadable: 1, drafts: [{ tabId: 'tab_1', seq: 1 }] });
  });

  it('keeps the source hash while the draft lives and follows a moved file', async () => {
    const source = path.join(dir, 'a.txt');
    fs.writeFileSync(source, 'one');
    rememberVersion(source, 'one');
    await putDraft(draft(1, { filePath: source }));
    const first = (await listDrafts()).drafts[0].sourceHash;
    fs.writeFileSync(source, 'two');
    await putDraft(draft(2, { filePath: source }));
    expect((await listDrafts()).drafts[0].sourceHash).toBe(first);
    await remapDraftPaths([{ from: source, to: `${source}.moved` }]);
    expect((await listDrafts()).drafts[0].filePath).toBe(`${source}.moved`);
  });
});
