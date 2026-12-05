import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dir = '';
vi.mock('../storageRoots', () => ({ draftsDir: () => dir }));
vi.mock('electron', () => ({
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (text: string) => Buffer.from(text),
    decryptStringAsync: async (data: Buffer) => ({ result: data.toString() })
  }
}));

import { draftIdFor, readDrafts, transition } from '../draftStore';
import { rememberVersion } from '../fileVersions';

let source = '';
const input = (seq: number, content = 'text', filePath: string | null = source) =>
  transition(draftIdFor('tab_1', filePath), { type: 'input', input: { tabId: 'tab_1', title: 'a.md', content, filePath, seq }, isApproved: () => true });
const start = () => transition(draftIdFor('tab_1', source), { type: 'start' });
const stored = (id: string) => JSON.parse(Buffer.from(JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf-8')).data, 'base64').toString());

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transition-'));
  source = path.join(dir, 'a.md');
  fs.writeFileSync(source, 'one');
  rememberVersion(source, 'one');
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('draft transitions (design section b)', () => {
  it('none + input: editing, with the version recorded', async () => {
    const next = await input(1);
    expect(next).toMatchObject({ state: 'editing', approve: true });
    expect(stored(next.id).sourceHash).toBeTruthy();
  });

  it('editing + input: the version stays and an older seq is refused', async () => {
    const { id } = await input(2);
    const first = stored(id).sourceHash;
    rememberVersion(source, 'two');
    await input(3, 'more');
    expect(stored(id).sourceHash).toBe(first);
    expect(await input(1)).toMatchObject({ ok: false, stale: true });
  });

  it.each(['saved', 'discard'] as const)('editing + %s: deleted only with the matching seq', async (type) => {
    const { id } = await input(2);
    expect((await transition(id, { type, seq: 1 })).ok).toBe(false);
    expect((await transition(id, { type, seq: 2 })).state).toBe(type === 'saved' ? 'saved' : 'discarded');
    expect(fs.existsSync(path.join(dir, `${id}.json`))).toBe(false);
  });

  it('editing + start with another file content: held aside, not approved', async () => {
    await input(1);
    fs.writeFileSync(source, 'changed');
    const next = await start();
    expect(next).toMatchObject({ state: 'held', approve: false });
    expect(next.id.startsWith('held_')).toBe(true);
  });

  const held = async () => {
    await input(1);
    fs.writeFileSync(source, 'changed');
    return (await start()).id;
  };

  it('held + both: kept as an unnamed document', async () => {
    const next = await transition(await held(), { type: 'answer', choice: 'both' });
    expect(next).toMatchObject({ state: 'editing', id: 'tab_1' });
    expect(stored('tab_1').filePath).toBeNull();
  });

  it('held + disk: deleted', async () => {
    const id = await held();
    expect((await transition(id, { type: 'answer', choice: 'disk' })).state).toBe('discarded');
    expect(fs.existsSync(path.join(dir, `${id}.json`))).toBe(false);
  });

  it('held + cancel: unchanged', async () => {
    const id = await held();
    expect(await transition(id, { type: 'answer', choice: 'cancel' })).toMatchObject({ state: 'held', id, approve: false });
    expect(fs.existsSync(path.join(dir, `${id}.json`))).toBe(true);
  });

  it('editing + start without the file: unnamed', async () => {
    await input(1);
    fs.rmSync(source);
    expect(await start()).toMatchObject({ state: 'missing', id: 'tab_1', approve: false });
  });

  it('editing + start with an unreadable file: set aside, not approved; readable again: judged by hash', async () => {
    await input(1);
    fs.rmSync(source);
    fs.mkdirSync(source);
    const next = await start();
    expect(next).toMatchObject({ state: 'unreadable', approve: false });
    fs.rmdirSync(source);
    fs.writeFileSync(source, 'one');
    expect(await transition(next.id, { type: 'start' })).toMatchObject({ state: 'editing', approve: true });
  });

  it('editing + moved: editing under the new name', async () => {
    const { id } = await input(1);
    const to = path.join(dir, 'b.md');
    const next = await transition(id, { type: 'moved', to });
    expect(next).toMatchObject({ state: 'editing', id: draftIdFor('tab_1', to) });
    expect(stored(next.id).filePath).toBe(to);
  });

  it('never lets an earlier draft replace a newer one, and takes the same text twice once', async () => {
    const newer = await input(5, 'newer', null);
    const old = await input(0, 'older', null);
    expect(old.ok).toBe(true);
    expect(old.id).not.toBe(newer.id);
    expect(stored(newer.id).content).toBe('newer');
    expect(stored(old.id).content).toBe('older');
    expect(await input(0, 'newer', null)).toMatchObject({ ok: true, id: newer.id });
  });

  it('keeps version and approval of a draft set aside as unreadable', async () => {
    const { id } = await input(1);
    const version = stored(id).sourceHash;
    fs.rmSync(source);
    fs.mkdirSync(source);
    await start();
    rememberVersion(source, 'something else');
    const next = await transition(id, { type: 'input', input: { tabId: 'tab_1', title: 'a.md', content: 'typed', filePath: source, seq: 2 }, isApproved: () => false });
    expect(stored(next.id)).toMatchObject({ sourceHash: version, approved: true });
  });

  it('gives the path to the newest of two drafts of one file and keeps both texts', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    await input(1, 'held text');
    fs.writeFileSync(source, 'changed');
    await start();
    now.mockReturnValue(2000);
    rememberVersion(source, 'changed');
    // A tab opened later on the same file has another id
    await transition(draftIdFor('tab_2', source), { type: 'input', input: { tabId: 'tab_2', title: 'a.md', content: 'later text', filePath: source, seq: 2 }, isApproved: () => true });
    const drafts = await readDrafts();
    expect(drafts.map((d) => [d.content, d.filePath, d.state])).toEqual([['held text', null, 'editing'], ['later text', source, 'editing']]);
  });

  it('asks about a file the app never read, wrote or was given, and reads it only after the user agrees', async () => {
    const other = path.join(dir, 'unknown.txt');
    fs.writeFileSync(other, 'on disk');
    const { id } = await transition(draftIdFor('tab_1', other), { type: 'input', input: { tabId: 'tab_1', title: 'a.md', content: 'typed', filePath: other, seq: 1 }, isApproved: () => false });
    const held = await transition(id, { type: 'start' });
    expect(held).toMatchObject({ state: 'held', draft: { filePath: other, content: 'typed' } });
    expect(held.changedOnDisk).toBeUndefined();
    for (const confirmRead of [undefined, async () => false]) {
      const refused = await transition(held.id, { type: 'answer', choice: 'disk', confirmRead });
      expect(refused).toMatchObject({ ok: false });
      expect(refused.changedOnDisk).toBeUndefined();
      expect(stored(held.id).content).toBe('typed');
    }
    const agreed = await transition(held.id, { type: 'answer', choice: 'disk', confirmRead: async () => true });
    expect(agreed.changedOnDisk?.toString()).toBe('on disk');
  });

  it('does not answer a draft that is not held, and gives it back on "open both" without reading', async () => {
    const other = path.join(dir, 'unknown.txt');
    fs.writeFileSync(other, 'on disk');
    const { id } = await transition(draftIdFor('tab_1', other), { type: 'input', input: { tabId: 'tab_1', title: 'a.md', content: 'typed', filePath: other, seq: 1 }, isApproved: () => false });
    expect(await transition(id, { type: 'answer', choice: 'disk', confirmRead: async () => true })).toMatchObject({ ok: false });
    expect(stored(id).content).toBe('typed');
    const held = await transition(id, { type: 'start' });
    const both = await transition(held.id, { type: 'answer', choice: 'both', confirmRead: async () => false });
    expect(both).toMatchObject({ ok: true, state: 'editing' });
    expect(both.changedOnDisk).toBeUndefined();
    expect(stored(both.id)).toMatchObject({ content: 'typed', filePath: null });
  });

  it('keeps a draft tied to a file on a drive that is away', async () => {
    const away = 'Q:\\away\\a.md';
    await input(1, 'text', away);
    const found = await transition(draftIdFor('tab_1', away), { type: 'start' });
    expect(found).toMatchObject({ state: 'unreadable', draft: { filePath: away } });
  });

  it('keeps both texts when two earlier drafts name one file', async () => {
    await input(0, 'first');
    const second = await transition(draftIdFor('tab_2', source), { type: 'input', input: { tabId: 'tab_2', title: 'a.md', content: 'second', filePath: source, seq: 0 }, isApproved: () => false });
    expect(stored(second.id).content).toBe('second');
    expect(stored(draftIdFor('tab_1', source)).content).toBe('first');
  });
});
