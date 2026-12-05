/**
 * One tab per file: saving onto a file that another tab holds asks first, and that tab keeps its text as unnamed.
 */
import { t } from '../../core/i18n.js';
import { showChoiceModal } from '../../ui/notifications/confirmModal.js';
import { writeDraft } from './draftStore.js';
import { holdWritesOf } from './writeQueue.js';

export const samePath = (a, b) => Boolean(a && b) && a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();

/** The tabs other than `tab` that hold `filePath` */
export const holdersOf = (openTabs, filePath, tab) => openTabs.filter((other) => other !== tab && samePath(other.filePath, filePath));

/** Asks before `filePath` is taken from the tabs that hold it. */
export async function confirmTakePath(filePath) {
  return Boolean(await showChoiceModal({
    title: t('save_held_title'),
    message: t('save_held_message'),
    detail: filePath,
    type: 'warning',
    choices: [{ id: 'overwrite', text: t('save_held_confirm'), danger: true }]
  }));
}

/** The other tabs keep their text as unnamed documents. */
export async function releasePath(holders) {
  for (const other of holders) {
    // No discard here: storing the draft under its new name removes the former one afterwards
    other.filePath = null;
    other.isDirty = true;
    await writeDraft(other);
  }
}

/** Like api.saveFile, for the text of `tab` while `openTabs` are open. */
export async function saveDocument(api, openTabs, tab, content, defaultName, forceDialog) {
  const others = openTabs.filter((other) => other !== tab && other.filePath);
  const held = others.map((other) => other.filePath);
  let res = await api.saveFile(content, defaultName, forceDialog, ...(held.length ? [held] : []));
  if (!res?.heldPath) return res;
  const target = res.heldPath;
  if (!(await confirmTakePath(target))) return { success: false, canceled: true };
  const holders = holdersOf(openTabs, target, tab);
  // Their own saves wait, so that none lands on the file after this one
  const release = await holdWritesOf(holders);
  try {
    res = await api.saveFile(content, target, false, [], true);
    if (res?.success) await releasePath(holders);
  } finally {
    release();
  }
  return res;
}
