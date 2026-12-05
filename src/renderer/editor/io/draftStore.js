/**
 * Drafts of unsaved text. They are kept by the main process (encrypted files in app data); a draft is not a save.
 * In "memory only" mode nothing is written: the text lives in the open editor and a crash loses it.
 */
import { STORAGE_KEYS, TIMINGS } from '../../core/constants.js';
import { readStorage, writeStorage, removeStorage } from '../../core/storage.js';
import { t } from '../../core/i18n.js';
import { showToast } from '../../ui/notifications/toastManager.js';

export const DRAFT_PREFIX = 'autosave_';

/** Tabs waiting for the pause in typing: { tab, handle, since } */
const timers = new Map();
/** Per tab: the latest seq taken, the latest seq stored, and the seq up to which the draft was discarded */
const seqs = new Map();
const stored = new Map();
const discarded = new Map();
/** Drafts of earlier versions that are not stored yet; they stay in the settings file until they are */
const pending = new Map();
let portableMode = null;
let failureShown = false;

const api = () => (typeof window !== 'undefined' ? window.engineAPI : undefined);

async function isPortable() {
  portableMode ??= Promise.resolve(api()?.getStartupStatus?.())
    .then((status) => status?.installMode === 'portable')
    .catch(() => false);
  return portableMode;
}

/** 'encrypted' or 'memory'. With no choice stored, a portable copy keeps drafts in memory only. */
export async function getDraftMode() {
  const stored = readStorage(STORAGE_KEYS.DRAFT_MODE);
  if (stored === 'encrypted' || stored === 'memory') return stored;
  return (await isPortable()) ? 'memory' : 'encrypted';
}

/** Switching to memory only deletes no draft; switching to encrypted writes the unsaved tabs at once. */
export function setDraftMode(mode, openTabs) {
  writeStorage(STORAGE_KEYS.DRAFT_MODE, mode);
  for (const tab of openTabs) {
    // A tab nothing was typed in (the welcome document) gets no draft, so it does not come back as unsaved text
    if (mode === 'encrypted' && (tab.isDirty || tab.isUnsavedCopy)) writeDraft(tab);
  }
}

function reportFailure(error) {
  console.warn('[Draft] Write failed:', error);
  if (failureShown) return;
  failureShown = true;
  showToast(t('draft_write_failed'), 'warning');
}

/** Drops a write that is still waiting; a stored draft stays. */
export function cancelDraft(tab) {
  clearTimeout(timers.get(tab.id)?.handle);
  timers.delete(tab.id);
}

const isDiscarded = (id, seq) => seq <= (discarded.get(id) || 0);

const remove = (id, seq) => api()?.deleteDraft?.(id, seq)?.catch((err) => console.warn('[Draft] Delete failed:', err));

/** A restored tab owns its stored draft, so saving or closing it removes the draft. */
export function adoptDraft(tabId, id, seq) {
  seqs.set(tabId, seq);
  stored.set(tabId, { id, seq });
}

/** Follows drafts that were renamed because their files moved. */
export function renameStoredDrafts(renamed = []) {
  for (const draft of stored.values()) {
    const next = renamed.find((item) => item.from === draft.id);
    if (next) draft.id = next.to;
  }
}

const running = new Set();

/** Writes the draft of a tab now and resolves to true when it is stored. `rehash` takes the hash of the file as it is now (after a save). */
export function writeDraft(tab, { rehash = false } = {}) {
  const job = write(tab, rehash);
  running.add(job);
  job.finally(() => running.delete(job));
  return job;
}

async function write(tab, rehash) {
  cancelDraft(tab);
  if (!api()?.putDraft || !tab.model || tab.model.isDisposed?.()) return false;
  // Taken before any wait, so that a later save or close cannot be overtaken by this write
  // Time based, so that it also grows past a draft of an earlier run (a bundle brings tab ids back)
  const seq = Math.max((seqs.get(tab.id) || 0) + 1, Date.now());
  seqs.set(tab.id, seq);
  const draft = { tabId: tab.id, title: tab.title, content: tab.model.getValue(), filePath: tab.filePath || null, seq, ...(rehash && { rehash }) };
  if ((await getDraftMode()) !== 'encrypted' || seqs.get(tab.id) !== seq || isDiscarded(tab.id, seq)) return false;
  try {
    const res = await api().putDraft(draft);
    if (res?.stale) return false;
    if (!res?.ok) reportFailure(res?.error);
    // The tab was saved or closed while this write was on its way
    else if (isDiscarded(tab.id, seq)) await remove(res.id, seq);
    else {
      const previous = stored.get(tab.id);
      // A later write answered first (under another name): its draft is the one to keep
      if (previous && previous.seq > seq) {
        if (previous.id !== res.id) await remove(res.id, seq);
        return true;
      }
      stored.set(tab.id, { id: res.id, seq });
      // The document got another name (a first save, a rename): its draft under the old one goes
      if (previous && previous.id !== res.id) await remove(previous.id, previous.seq);
      return true;
    }
  } catch (err) {
    reportFailure(err);
  }
  return false;
}

/** Writes the draft after a short pause in typing, and at the latest after the maximum wait while typing goes on. */
export function scheduleDraft(tab) {
  const since = timers.get(tab.id)?.since ?? Date.now();
  cancelDraft(tab);
  const wait = Math.max(0, Math.min(TIMINGS.DRAFT_PAUSE_MS, since + TIMINGS.DRAFT_MAX_WAIT_MS - Date.now()));
  timers.set(tab.id, { tab, since, handle: setTimeout(() => writeDraft(tab), wait) });
}

/** Writes every waiting draft (before the window closes). */
export function flushDrafts() {
  for (const { tab } of [...timers.values()]) writeDraft(tab);
  return Promise.all([...running]);
}

if (typeof window !== 'undefined') {
  window.addEventListener?.('app:beforeExit', (event) => event.detail?.tasks?.push(flushDrafts()));
}

/** Stores the drafts of every unsaved tab and resolves to the tabs whose text would be lost by closing. */
export async function unstoredTabs(openTabs) {
  const unsaved = openTabs.filter((tab) => tab.isDirty || (!tab.filePath && tab.isUnsavedCopy && tab.model.getValue() !== ''));
  const kept = await Promise.all(unsaved.map((tab) => writeDraft(tab)));
  // A tab saved while its draft was written has nothing to lose
  return unsaved.filter((tab, i) => !kept[i] && (tab.isDirty || !tab.filePath));
}

/** Removes the draft of a tab that was saved or closed. */
export function discardDraft(tab) {
  cancelDraft(tab);
  if (seqs.has(tab.id)) discarded.set(tab.id, seqs.get(tab.id));
  const draft = stored.get(tab.id);
  if (!draft) return;
  stored.delete(tab.id);
  remove(draft.id, draft.seq);
}

/** After a save that did not take in the latest text: starts a new draft on top of the saved file. */
export function renewDraft(tab) {
  discardDraft(tab);
  return writeDraft(tab, { rehash: true });
}

/** Points drafts that still wait for the migration at files that were moved. */
export function remapPendingDrafts(remap) {
  for (const [key, value] of pending) {
    const draft = parseDraft(value);
    if (draft && remap(draft)) pending.set(key, JSON.stringify(draft));
  }
}

/** Settings file entries of drafts that still have to be stored (see migrateDrafts). */
export const pendingDraftEntries = () => Object.fromEntries(pending);

function parseDraft(value) {
  try {
    const draft = JSON.parse(value);
    return typeof draft?.content === 'string' ? draft : null;
  } catch {
    return null;
  }
}

/**
 * Moves the drafts of earlier versions out of browser storage and the settings file into the draft store.
 * An entry is removed only after it is stored. Resolves to true when the settings file has to be written again.
 * @param {Record<string, string>} fileSettings the entries read from .settings.json
 */
export async function migrateDrafts(fileSettings = {}) {
  const found = new Map();
  const keep = (key, value) => {
    if (!key?.startsWith(DRAFT_PREFIX)) return;
    const draft = parseDraft(value);
    if (!draft) return;
    const other = found.get(key);
    if (!other || (draft.timestamp || 0) >= (other.draft.timestamp || 0)) found.set(key, { value, draft });
  };
  Object.entries(fileSettings).forEach(([key, value]) => keep(key, value));
  for (let i = 0; i < localStorage.length; i++) keep(localStorage.key(i), localStorage.getItem(localStorage.key(i)));

  let moved = false;
  for (const [key, { value, draft }] of found) {
    pending.set(key, value);
    try {
      const res = await api()?.putDraft?.({
        tabId: key.slice(DRAFT_PREFIX.length),
        title: String(draft.title || ''),
        content: draft.content,
        filePath: draft.filePath || null,
        seq: 0
      });
      if (!res?.ok) continue;
      pending.delete(key);
      removeStorage(key);
      moved = true;
    } catch (err) {
      console.warn('[Draft] Migration failed:', err);
    }
  }
  return moved;
}

/** Tells the user about drafts that cannot be opened here; they are kept. */
export async function reportUnreadableDrafts() {
  const res = await api()?.listDrafts?.();
  if (res?.unreadable) showToast(t('draft_unreadable', { count: res.unreadable }), 'warning');
}
