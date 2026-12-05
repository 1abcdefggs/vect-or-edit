/**
 * Opens the drafts of the last run as tabs. A file that changed on disk is never overwritten: the user chooses.
 */
import { t } from '../../core/i18n.js';
import { showChoiceModal } from '../../ui/notifications/confirmModal.js';
import { tabs, createNewTab, closeUntouchedTab } from '../tabs/tabState.js';
import { adoptDraft, writeDraft } from './draftStore.js';
import { markDraftsRestored } from './restoreGate.js';
import { samePath } from './openDocuments.js';
import { showToast } from '../../ui/notifications/toastManager.js';
import { editorEvents } from '../core/editorEvents.js';

const sameText = (a, b) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

function openDraft(draft, wantedPath) {
  // One tab per file: when the path is already open, the draft comes in as unnamed
  const taken = wantedPath && tabs.some((other) => samePath(other.filePath, wantedPath));
  const filePath = taken ? null : wantedPath;
  // An unnamed draft is stored under its tab id: the tab takes the storage name, so it never writes over another draft
  const tab = createNewTab(draft.title, draft.content, filePath, draft.filePath ? draft.tabId : draft.id);
  if (!tab) return;
  tab.isDirty = true;
  tab.noAutoSave = !draft.autoSave;
  if (taken) showToast(t('draft_path_open', { name: draft.title }), 'info');
  editorEvents.emit('onTabRenderNeeded');
  adoptDraft(tab.id, draft.id, draft.seq);
  // The tab would store under another name (path dropped, id in use): the stored draft follows it
  if (filePath !== draft.filePath || (!filePath && tab.id !== draft.id)) writeDraft(tab);
}

async function askConflict(api, draft) {
  // Without a recorded version (or with the file not read) a change cannot be claimed
  const unread = draft.diskContent == null;
  const unknown = unread || draft.versionUnknown;
  if (!unread && sameText(draft.diskContent, draft.content)) {
    await api.deleteDraft(draft.id, draft.seq);
    return;
  }
  const choice = await showChoiceModal({
    title: t(unknown ? 'draft_unknown_title' : 'draft_conflict_title'),
    message: t(unknown ? 'draft_unknown_message' : 'draft_conflict_message', { name: draft.title }),
    detail: draft.filePath,
    type: 'warning',
    choices: [
      { id: 'both', text: t('draft_conflict_both'), primary: true },
      { id: 'disk', text: t('draft_conflict_disk'), danger: true }
    ]
  });
  // Cancel keeps the draft for the next start
  if (!choice) return;
  const answer = await api.answerDraft(draft.id, choice);
  if (!answer?.ok) {
    if (!answer?.canceled) showToast(t('draft_answer_failed', { name: draft.title }), 'warning');
    return;
  }
  if (answer.diskContent != null && !tabs.some((other) => samePath(other.filePath, draft.filePath))) {
    const disk = createNewTab(draft.title, answer.diskContent, answer.diskKeepsPath ? draft.filePath : null);
    if (disk) {
      disk.noAutoSave = !answer.autoSave;
      editorEvents.emit('onTabRenderNeeded');
    }
  }
  if (choice === 'both') openDraft({ ...draft, id: answer.id, filePath: null, autoSave: false }, null);
}

async function restore() {
  const api = window.engineAPI;
  if (!api?.readDrafts) return;
  // Only the tabs of the start (the welcome document) may be closed, not one opened while the drafts are read
  const initial = [...tabs];
  const drafts = await api.readDrafts();
  if (!drafts.length) return;

  for (const draft of drafts) {
    if (draft.state === 'held') await askConflict(api, draft);
    // A file that is gone comes back without a path
    else openDraft(draft, draft.filePath);
  }

  if (tabs.length > initial.length) initial.forEach(closeUntouchedTab);
}

export const restoreDrafts = () => restore().finally(markDraftsRestored);
