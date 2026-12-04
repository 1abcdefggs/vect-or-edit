/**
 * @api-source electron: safeStorage
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-04 (breaking changes read down to part of 23.0; async methods only; skill electron-api)
 */
/**
 * Unsaved text of tabs (ADR-10), one encrypted file per tab in <layer 2>/drafts/.
 * `seq` stays outside the encrypted part so that writes and deletes can be ordered without decrypting.
 */
import { safeStorage } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { draftsDir } from './storageRoots';

export interface DraftInput {
  tabId: string;
  filePath: string | null;
  title: string;
  content: string;
  seq: number;
}

export interface Draft extends DraftInput {
  /** SHA-256 of the file the draft was started from; null when the tab has no file */
  sourceHash: string | null;
  updatedAt: number;
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const EXTENSION = '.json';

const draftPath = (tabId: string): string => path.join(draftsDir(), `${tabId}${EXTENSION}`);

const isDraftInput = (v: any): v is DraftInput =>
  typeof v?.tabId === 'string' && ID_PATTERN.test(v.tabId) && typeof v.title === 'string' &&
  typeof v.content === 'string' && Number.isFinite(v.seq) && (v.filePath === null || typeof v.filePath === 'string');

/** Operations on one tab run one after another */
const queues = new Map<string, Promise<unknown>>();
function inOrder<T>(tabId: string, task: () => Promise<T>): Promise<T> {
  const next = (queues.get(tabId) ?? Promise.resolve()).catch(() => {}).then(task);
  queues.set(tabId, next);
  void next.catch(() => {}).then(() => { if (queues.get(tabId) === next) queues.delete(tabId); });
  return next;
}

async function readEnvelope(tabId: string): Promise<{ seq: number; data: string } | null> {
  try {
    const envelope = JSON.parse(await fs.readFile(draftPath(tabId), 'utf-8'));
    return Number.isFinite(envelope?.seq) && typeof envelope.data === 'string' ? envelope : null;
  } catch {
    return null;
  }
}

async function decrypt(data: string): Promise<Draft> {
  const { result } = await safeStorage.decryptStringAsync(Buffer.from(data, 'base64'));
  return JSON.parse(result);
}

async function write(draft: Draft): Promise<void> {
  const data = (await safeStorage.encryptStringAsync(JSON.stringify(draft))).toString('base64');
  const target = draftPath(draft.tabId);
  await fs.mkdir(draftsDir(), { recursive: true });
  await fs.writeFile(`${target}.tmp`, JSON.stringify({ seq: draft.seq, data }), 'utf-8');
  await fs.rename(`${target}.tmp`, target);
}

async function hashFile(filePath: string | null): Promise<string | null> {
  if (!filePath) return null;
  try {
    return createHash('sha256').update(await fs.readFile(filePath)).digest('hex');
  } catch {
    return null;
  }
}

const exists = (p: string): Promise<boolean> => fs.access(p).then(() => true, () => false);

export async function putDraft(input: unknown): Promise<{ ok: boolean; error?: string }> {
  if (!isDraftInput(input)) return { ok: false, error: 'Invalid draft' };
  const { tabId, filePath, title, content, seq } = input;
  const rehash = (input as { rehash?: unknown }).rehash === true;
  return inOrder(tabId, async () => {
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return { ok: false, error: 'OS secure storage is unavailable.' };
      const envelope = await readEnvelope(tabId);
      const stored = envelope ? await decrypt(envelope.data).catch(() => null) : null;
      // A draft that cannot be opened here is never overwritten: it is moved aside and kept
      if (!stored && await exists(draftPath(tabId))) await fs.rename(draftPath(tabId), draftPath(`${tabId}-kept-${Date.now()}`));
      else if (envelope && envelope.seq > seq) return { ok: true };
      // The hash of the version the text started from stays while the draft lives
      const sourceHash = !rehash && stored && stored.filePath === filePath ? stored.sourceHash
        // seq 0 is a draft of an earlier version: which version of the file it started from is unknown
        : seq === 0 ? null : await hashFile(filePath);
      await write({ tabId, filePath, title, content, seq, sourceHash, updatedAt: Date.now() });
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  });
}

/** Deletes the draft only when its seq is the one given, so a newer draft is never lost. */
export async function deleteDraft(tabId: unknown, seq: unknown): Promise<{ ok: boolean }> {
  if (typeof tabId !== 'string' || !ID_PATTERN.test(tabId)) return { ok: false };
  return inOrder(tabId, async () => {
    if ((await readEnvelope(tabId))?.seq !== seq) return { ok: false };
    await fs.rm(draftPath(tabId), { force: true });
    return { ok: true };
  });
}

async function storedIds(): Promise<string[]> {
  try {
    return (await fs.readdir(draftsDir()))
      .filter((name) => name.endsWith(EXTENSION))
      .map((name) => name.slice(0, -EXTENSION.length))
      .filter((id) => ID_PATTERN.test(id));
  } catch {
    return [];
  }
}

/** The stored drafts without their text. A file that cannot be opened (another PC or account) is counted and kept. */
export async function listDrafts(): Promise<{ drafts: Array<Omit<Draft, 'content'>>; unreadable: number }> {
  const drafts: Array<Omit<Draft, 'content'>> = [];
  let unreadable = 0;
  for (const tabId of await storedIds()) {
    try {
      const envelope = await readEnvelope(tabId);
      if (!envelope) throw new Error('Damaged draft');
      const { content: _content, ...rest } = await decrypt(envelope.data);
      drafts.push(rest);
    } catch {
      unreadable += 1;
    }
  }
  return { drafts, unreadable };
}

/** Points drafts at files that were moved. */
export async function remapDraftPaths(moved: Array<{ from: string; to: string }>): Promise<void> {
  const key = (p: string) => p.replace(/\//g, '\\').toLowerCase();
  const targets = new Map(moved.map((m) => [key(m.from), m.to]));
  for (const tabId of await storedIds()) {
    await inOrder(tabId, async () => {
      const envelope = await readEnvelope(tabId);
      if (!envelope) return;
      const draft = await decrypt(envelope.data);
      const to = draft.filePath ? targets.get(key(draft.filePath)) : undefined;
      // A name clash can have renamed the file: the title follows
      if (to) await write({ ...draft, filePath: to, title: path.win32.basename(to) });
    }).catch((err) => console.warn('[Drafts] Could not update a moved path:', err));
  }
}
