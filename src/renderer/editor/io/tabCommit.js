/**
 * Writes one tab to its file. The tab is marked clean only after the main process confirms the write,
 * and only when the text did not change while the write was in flight.
 * Writes to the same tab run one after another, so an older save cannot land after a newer one.
 *
 * @returns {Promise<{ ok: true, filePath: string } | { ok: false, canceled?: true, error?: string }>}
 */
import { discardDraft, renewDraft } from './draftStore.js';
import { saveDocument } from './openDocuments.js';
import { pendingWrites, queueWrite } from './writeQueue.js';
import { tabs } from '../tabs/tabState.js';
import { editorEvents } from '../core/editorEvents.js';

let gate = null;

/**
 * Holds back writes asked for from now on, for as long as files are being moved. Resolves, once the writes already
 * under way have ended, to the function that lets the held writes go; they read the tab's path at that point.
 */
export async function holdTabWrites() {
  const running = [...pendingWrites.values()];
  let open;
  const own = new Promise((resolve) => { open = resolve; });
  gate = own;
  await Promise.allSettled(running);
  return () => {
    if (gate === own) gate = null;
    open();
  };
}

export function commitTabToFile(tab, api = typeof window !== 'undefined' ? window.engineAPI : undefined) {
  const held = gate;
  const askedPath = tab?.filePath;
  return queueWrite(tab?.id, async () => {
    await held;
    // Another tab took the path while this write waited: it must not turn into a save dialog
    if (askedPath && !tab.filePath) return { ok: false, canceled: true };
    return writeTab(tab, api);
  });
}

async function writeTab(tab, api) {
  if (!tab || !tab.model) return { ok: false, error: 'No editor model' };
  if (!api || typeof api.saveFile !== 'function') return { ok: false, error: 'Save API unavailable' };

  const content = tab.model.getValue();
  const hasPath = !!tab.filePath;

  let res;
  try {
    // An absolute path writes directly; without one, the main process shows a save dialog.
    res = await saveDocument(api, tabs, tab, content, tab.filePath || tab.title || 'untitled.md', !hasPath);
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }

  if (res?.canceled) return { ok: false, canceled: true };

  const savedPath = res?.filePath || res?.path;
  if (!res?.success || !savedPath) {
    return { ok: false, error: res?.error || 'Write failed' };
  }

  tab.filePath = savedPath;
  tab.noAutoSave = false;
  tab.isUnsavedCopy = false;
  // Files are always written as UTF-8
  tab.encoding = 'UTF-8';
  editorEvents.emit('onStatusBarUpdateNeeded', tab.title);
  if (tab.model.getValue() === content) {
    tab.isDirty = false;
    discardDraft(tab);
  } else {
    renewDraft(tab);
  }
  return { ok: true, filePath: savedPath };
}
