/**
 * @api-source electron: safeStorage
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-04 (breaking changes read down to part of 23.0; async methods only; skill electron-api)
 */
/**
 * Unsaved text of tabs (ADR-10), one encrypted file per document in <layer 2>/drafts/.
 * `seq` stays outside the encrypted part so that writes and deletes can be ordered without decrypting.
 */
import { safeStorage } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { draftsDir } from './storageRoots';
import { knownVersion, moveVersion } from './fileVersions';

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
  /** The user chose filePath in a dialog, so a restored tab may be saved there without asking again */
  approved?: boolean;
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const EXTENSION = '.json';

/** One draft per document: a document with a file is named after its path, an unnamed one after its tab. */
export const draftIdFor = (tabId: string, filePath: string | null): string =>
  filePath ? `doc_${createHash('sha256').update(path.resolve(filePath).toLowerCase()).digest('hex')}` : tabId;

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

async function write(draft: Draft, id = draftIdFor(draft.tabId, draft.filePath)): Promise<void> {
  const data = (await safeStorage.encryptStringAsync(JSON.stringify(draft))).toString('base64');
  const target = draftPath(id);
  await fs.mkdir(draftsDir(), { recursive: true });
  await fs.writeFile(`${target}.tmp`, JSON.stringify({ seq: draft.seq, data }), 'utf-8');
  await fs.rename(`${target}.tmp`, target);
}

const exists = (p: string): Promise<boolean> => fs.access(p).then(() => true, () => false);

export type DraftState = 'none' | 'editing' | 'saved' | 'discarded' | 'held' | 'missing' | 'unreadable';

export type ConfirmRead = (filePath: string, choice: 'both' | 'disk') => Promise<boolean>;

export type DraftEvent =
  | { type: 'input'; input: DraftInput & { rehash?: boolean }; isApproved: (filePath: string) => boolean }
  | { type: 'saved'; seq: unknown }
  | { type: 'discard'; seq: unknown }
  | { type: 'start' }
  | { type: 'answer'; choice: 'both' | 'disk' | 'cancel'; confirmRead?: ConfirmRead }
  | { type: 'moved'; to: string };

export interface Transition {
  /** The user declined to have the file read */
  canceled?: boolean;
  ok: boolean;
  /** The storage name after the event */
  id: string;
  state: DraftState;
  /** The tab may write its path without a dialog. Autosave follows this and nothing else. */
  approve: boolean;
  draft?: Draft & { seq: number };
  /** The bytes now on disk, when the file differs from the version the draft started from */
  changedOnDisk?: Buffer;
  stale?: boolean;
  error?: string;
}

/** A draft waiting for an answer, or for its file to be readable, is stored aside so no new draft replaces it */
const HELD = 'held_';

const result = (id: string, state: DraftState, extra: Partial<Transition> = {}): Transition =>
  ({ ok: true, id, state, approve: false, ...extra });

const mayWrite = (draft: Draft): boolean => draft.filePath !== null && draft.approved === true;

async function load(id: string): Promise<(Draft & { seq: number }) | null> {
  const envelope = await readEnvelope(id);
  return envelope ? { ...await decrypt(envelope.data), seq: envelope.seq } : null;
}

async function setAside(id: string): Promise<string> {
  if (id.startsWith(HELD)) return id;
  let held = `${HELD}${id}`;
  if (await exists(draftPath(held))) held = `${held.slice(0, 80)}-${Date.now()}`;
  await fs.rename(draftPath(id), draftPath(held));
  return held;
}

/** A name for an unnamed document that replaces no other draft; `current` is the name being given up */
async function unnamedName(draft: Draft, current: string): Promise<string> {
  const name = draft.tabId;
  return name === current || !await exists(draftPath(name)) ? name : `${name.slice(0, 80)}-${Date.now()}`;
}

/** Stores the draft as an unnamed document (named after its tab) and removes the old name. */
async function makeUnnamed(id: string, draft: Draft & { seq: number }): Promise<string> {
  const next = await unnamedName(draft, id);
  await write({ ...draft, filePath: null, sourceHash: null, approved: false }, next);
  if (next !== id) await fs.rm(draftPath(id), { force: true });
  return next;
}

/** The draft of this tab that was set aside, if any */
async function findHeld(id: string, tabId: string, filePath: string | null): Promise<Draft | null> {
  if (!filePath) return null;
  for (const name of await storedIds()) {
    if (!name.startsWith(`${HELD}${id}`.slice(0, 80))) continue;
    const draft = await load(name).catch(() => null);
    if (draft && draft.tabId === tabId && draft.filePath === filePath) return draft;
  }
  return null;
}

async function onInput(id: string, event: Extract<DraftEvent, { type: 'input' }>): Promise<Transition> {
  const { tabId, filePath, title, content, seq, rehash } = event.input;
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return result(id, 'none', { ok: false, error: 'OS secure storage is unavailable.' });
  const envelope = await readEnvelope(id);
  const stored = envelope ? await decrypt(envelope.data).catch(() => null) : null;
  // A draft of an earlier version never replaces a stored one: another text stays as an unnamed document
  if (seq === 0 && stored) {
    if (stored.content === content) return result(id, 'editing');
    const name = `${tabId.slice(0, 60)}-old-${createHash('sha256').update(content).digest('hex').slice(0, 16)}`;
    await write({ tabId, filePath: null, title, content, seq, sourceHash: null, approved: false, updatedAt: Date.now() }, name);
    return result(name, 'editing');
  }
  // A draft that cannot be opened here is never overwritten: it is moved aside and kept
  if (!stored && await exists(draftPath(id))) await fs.rename(draftPath(id), draftPath(`${id.slice(0, 70)}-kept-${Date.now()}`));
  else if (envelope && envelope.seq > seq) return result(id, 'editing', { ok: false, stale: true });
  // The hash of the version the text started from stays while the draft lives
  const previous = stored ?? await findHeld(id, tabId, filePath);
  const sourceHash = !rehash && previous && previous.filePath === filePath ? previous.sourceHash
    // Only bytes the editor read or wrote count; unknown (also for seq 0) is asked about at restore
    : seq === 0 || !filePath ? null : knownVersion(filePath) ?? null;
  const approved = filePath !== null && (event.isApproved(filePath) || (previous?.filePath === filePath && previous.approved === true));
  const draft = { tabId, filePath, title, content, seq, sourceHash, approved, updatedAt: Date.now() };
  await write(draft, id);
  return result(id, 'editing', { approve: mayWrite(draft) });
}

const isKnown = (draft: Draft): boolean => Boolean(draft.sourceHash || draft.approved);

async function onStart(id: string, draft: Draft & { seq: number }): Promise<Transition> {
  if (!draft.filePath) return result(id, 'editing', { draft });
  // A path the app neither read, wrote nor got from a dialog is not read before the user agrees:
  // drafts must not be a way to read any file
  const known = isKnown(draft);
  let bytes: Buffer | null = null;
  try {
    if (known) bytes = await fs.readFile(draft.filePath);
    else await fs.stat(draft.filePath);
  } catch (err: any) {
    // A drive that is away also reports ENOENT: the file is gone only while its root can be reached
    if (err.code === 'ENOENT' && await exists(path.parse(draft.filePath).root)) return result(await makeUnnamed(id, draft), 'missing', { draft: { ...draft, filePath: null } });
    // A drive that is away or a locked file: the draft stays tied to it, and nothing is written there unasked
    return result(await setAside(id), 'unreadable', { draft });
  }
  // Whether it changed is unknown: the user is asked
  if (!bytes) return result(await setAside(id), 'held', { draft });
  if (createHash('sha256').update(bytes).digest('hex') === draft.sourceHash) return result(id, 'editing', { draft, approve: mayWrite(draft) });
  return result(await setAside(id), 'held', { draft, changedOnDisk: bytes });
}

async function onAnswer(id: string, draft: Draft & { seq: number }, choice: 'both' | 'disk' | 'cancel', confirmRead?: ConfirmRead): Promise<Transition> {
  // Only a draft held as a conflict is answered: this must not be another way to read a file
  if (!id.startsWith(HELD)) return result(id, 'editing', { ok: false });
  if (choice === 'cancel' || !draft.filePath) return result(id, 'held', { draft });
  // The file is read again: the tab opened now starts from these bytes
  let changedOnDisk: Buffer | undefined;
  try {
    // Asked by the main process, so that a script in the window cannot agree for the user
    if (isKnown(draft) || await confirmRead?.(draft.filePath, choice)) changedOnDisk = await fs.readFile(draft.filePath);
    else if (choice === 'disk') return result(id, 'held', { ok: false, canceled: true });
  } catch (err) {
    if (choice === 'disk') throw err;
  }
  const approve = mayWrite(draft);
  // "Open both" gives the draft back even when the file is not read
  if (choice === 'both') return result(await makeUnnamed(id, draft), 'editing', { draft, changedOnDisk, approve });
  await fs.rm(draftPath(id), { force: true });
  return result(id, 'discarded', { draft, changedOnDisk, approve });
}

async function onMoved(id: string, draft: Draft & { seq: number }, to: string): Promise<Transition> {
  const next = id.startsWith(HELD) ? id : draftIdFor(draft.tabId, to);
  // A name clash can have renamed the file: the title follows
  const moved = { ...draft, filePath: to, title: path.win32.basename(to) };
  await write(moved, next);
  if (next !== id) await fs.rm(draftPath(id), { force: true });
  return result(next, 'editing', { draft: moved });
}

/** The one place where the state of a draft changes (design section b). Events on one draft run in order. */
export function transition(id: string, event: DraftEvent): Promise<Transition> {
  return inOrder(id, async () => {
    try {
      if (event.type === 'input') return await onInput(id, event);
      if (event.type === 'saved' || event.type === 'discard') {
        // Only the matching seq is deleted, so a newer draft is never lost
        if ((await readEnvelope(id))?.seq !== event.seq) return result(id, 'editing', { ok: false });
        await fs.rm(draftPath(id), { force: true });
        return result(id, event.type === 'saved' ? 'saved' : 'discarded');
      }
      const draft = await load(id);
      if (!draft) return result(id, 'none', { ok: false });
      if (event.type === 'start') return await onStart(id, draft);
      if (event.type === 'answer') return await onAnswer(id, draft, event.choice, event.confirmRead);
      return await onMoved(id, draft, event.to);
    } catch (err: any) {
      return result(id, 'none', { ok: false, error: err.message });
    }
  });
}

export async function putDraft(input: unknown, isApproved: (filePath: string) => boolean = () => false): Promise<{ ok: boolean; id?: string; stale?: boolean; error?: string }> {
  if (!isDraftInput(input)) return { ok: false, error: 'Invalid draft' };
  const { ok, id, stale, error } = await transition(draftIdFor(input.tabId, input.filePath), { type: 'input', input, isApproved });
  return ok ? { ok, id } : { ok, stale, error };
}

export async function deleteDraft(id: unknown, seq: unknown): Promise<{ ok: boolean }> {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return { ok: false };
  return { ok: (await transition(id, { type: 'discard', seq })).ok };
}

/** The user's answer for a draft whose file changed */
export async function answerDraft(id: unknown, choice: unknown, confirmRead?: ConfirmRead): Promise<Transition | null> {
  if (typeof id !== 'string' || !ID_PATTERN.test(id) || (choice !== 'both' && choice !== 'disk')) return null;
  return transition(id, { type: 'answer', choice, confirmRead });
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

export interface RestorableDraft extends Draft {
  /** The storage name, used to delete the draft */
  id: string;
  state: DraftState;
  approve: boolean;
  changedOnDisk: Buffer | null;
}

/**
 * Renames drafts of the earlier format (named after the tab) to the document name. When a document has two,
 * the newer takes the name and the older stays as an unnamed document, so no text is lost.
 */
async function adoptDocumentNames(): Promise<void> {
  for (const id of await storedIds()) {
    try {
      const envelope = await readEnvelope(id);
      if (!envelope) continue;
      const draft = await decrypt(envelope.data);
      const target = draftIdFor(draft.tabId, draft.filePath);
      if (!draft.filePath || id === target || id.startsWith(HELD)) continue;
      const other = await readEnvelope(target);
      const otherDraft = other ? await decrypt(other.data) : null;
      if (!otherDraft && await exists(draftPath(target))) continue;
      const older = otherDraft && otherDraft.updatedAt > draft.updatedAt ? draft : otherDraft;
      const olderName = older ? await unnamedName(older, older === draft ? id : target) : null;
      if (older) await write({ ...older, filePath: null, sourceHash: null, approved: false }, olderName as string);
      if (older !== draft) await write(draft);
      // An older draft written under the name being given up must stay
      if (olderName !== id) await fs.rm(draftPath(id), { force: true });
    } catch {
      // Unreadable drafts are reported by listDrafts and kept
    }
  }
}

/** Of several drafts of one file (a held one and a later one), the newest keeps the path; the others become unnamed. */
async function keepNewestPerFile(): Promise<void> {
  const files = new Map<string, Array<{ id: string; draft: Draft & { seq: number } }>>();
  for (const id of await storedIds()) {
    // Unreadable drafts are reported by listDrafts and kept
    const draft = await load(id).catch(() => null);
    if (!draft?.filePath) continue;
    const key = path.resolve(draft.filePath).toLowerCase();
    files.set(key, [...(files.get(key) ?? []), { id, draft }]);
  }
  for (const found of files.values()) {
    found.sort((a, b) => b.draft.updatedAt - a.draft.updatedAt || b.draft.seq - a.draft.seq);
    for (const { id, draft } of found.slice(1)) {
      await inOrder(id, () => makeUnnamed(id, draft)).catch((err) => console.warn('[Draft] Rename failed:', err));
    }
  }
}

/** The drafts that can be opened here, oldest first, each with its state. */
export async function readDrafts(): Promise<RestorableDraft[]> {
  await adoptDocumentNames();
  await keepNewestPerFile();
  const found: RestorableDraft[] = [];
  // Unreadable drafts are skipped here; listDrafts reports them and they are kept
  for (const stored of await storedIds()) {
    const { ok, id, state, approve, draft, changedOnDisk } = await transition(stored, { type: 'start' });
    if (ok && draft) found.push({ ...draft, id, state, approve, changedOnDisk: changedOnDisk ?? null });
  }
  return found.sort((a, b) => a.updatedAt - b.updatedAt);
}

export interface RemappedDraft {
  from: string;
  to: string;
}

/** Points drafts at files that were moved. Returns the storage names that changed. */
export async function remapDraftPaths(moved: Array<{ from: string; to: string }>): Promise<RemappedDraft[]> {
  const key = (p: string) => p.replace(/\//g, '\\').toLowerCase();
  const targets = new Map(moved.map((m) => [key(m.from), m.to]));
  moved.forEach(({ from, to }) => moveVersion(from, to));
  const renamed: RemappedDraft[] = [];
  for (const id of await storedIds()) {
    const filePath = await load(id).then((draft) => draft?.filePath, () => null);
    const to = filePath ? targets.get(key(filePath)) : undefined;
    if (!to) continue;
    const next = await transition(id, { type: 'moved', to });
    if (next.ok && next.id !== id) renamed.push({ from: id, to: next.id });
  }
  return renamed;
}
