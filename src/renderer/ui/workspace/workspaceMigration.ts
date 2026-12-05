/**
 * Asks to move the files at the top of the save folder into a working folder: once at start when documents are
 * there, and again whenever the user presses the button on the settings page.
 */
import { t, currentLang } from '../../core/i18n';
import { tabs } from '../../editor/tabs/tabState.js';
import { editorEvents } from '../../editor/core/editorEvents.js';
import { holdTabWrites } from '../../editor/io/tabCommit.js';
import { showChoiceModal } from '../notifications/confirmModal.js';
import { showToast } from '../notifications/toastManager.js';
import { syncSettingsToBackend } from '../settings/settingsState.js';
import { draftsRestored } from '../../editor/io/restoreGate.js';
import { remapPendingDrafts, renameStoredDrafts } from '../../editor/io/draftStore.js';
import { movedFileRemapper, remapMovedPaths } from './movedPaths';

function heading(text: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'confirm-file-heading';
  el.textContent = text;
  return el;
}

/** The file list. File names are set as text, never as markup. */
function buildList(documents: string[], others: string[]): { element: HTMLElement; picked: () => string[] } {
  const element = document.createElement('div');
  element.className = 'confirm-file-list';
  const boxes: HTMLInputElement[] = [];
  if (documents.length > 0) {
    element.append(heading(t('migration_documents')));
    for (const name of documents) {
      const row = document.createElement('div');
      row.textContent = name;
      element.append(row);
    }
  }
  if (others.length > 0) {
    element.append(heading(t('migration_others')));
    for (const name of others) {
      const row = document.createElement('label');
      row.className = 'confirm-check-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = name;
      boxes.push(box);
      row.append(box, document.createTextNode(name));
      element.append(row);
    }
  }
  return { element, picked: () => boxes.filter((b) => b.checked).map((b) => b.value) };
}

export async function offerWorkspaceMigration({ atStart }: { atStart: boolean }): Promise<void> {
  const api = window.engineAPI;
  if (!api?.getTopFiles) return;
  const found = await api.getTopFiles(currentLang);
  if (!found.success) throw new Error(found.error);
  const documents = found.documents ?? [];
  const others = found.others ?? [];
  if (atStart && !found.offer) return;
  if (documents.length + others.length === 0) {
    showToast(t('migration_nothing'), 'info');
    return;
  }

  const list = buildList(documents, others);
  // No primary choice: Enter must not move files
  const choice = await showChoiceModal({
    title: t('migration_title'),
    message: t('migration_message', { folder: found.folderName }),
    detail: atStart ? t('migration_later_hint') : undefined,
    content: list.element,
    cancelText: atStart ? t('migration_never') : t('common_cancel'),
    choices: [{ id: 'move', text: t('migration_move') }]
  });
  if (choice !== 'move') {
    // Only the start-up question is remembered; closing the one opened from Settings changes nothing
    if (atStart) await api.declineTopFilesMove();
    return;
  }

  const names = [...documents, ...list.picked()];
  if (names.length === 0) {
    showToast(t('migration_nothing'), 'info');
    return;
  }
  // No save may run between the move and the tabs learning the new paths: it would recreate the old file
  const release = await holdTabWrites();
  try {
    const result = await api.moveTopFiles(names, currentLang);
    if (!result.success) throw new Error(result.error);
    const moved = result.moved ?? [];
    if (moved.length > 0) {
      remapMovedPaths(moved, tabs, localStorage);
      remapPendingDrafts(movedFileRemapper(moved));
      renameStoredDrafts((result as any).drafts);
      await syncSettingsToBackend();
      editorEvents.emit('onTabRenderNeeded');
      showToast(t('migration_done', { count: moved.length }), 'success');
    }
    if (result.failed?.length) showToast(t('migration_failed', { count: result.failed.length }), 'error');
  } finally {
    release();
  }
}

export function initWorkspaceMigration(): void {
  const run = async (atStart: boolean) => {
    if (atStart) await draftsRestored;
    await offerWorkspaceMigration({ atStart }).catch((err) => console.warn('[Migration] Could not move the files:', err));
  };
  window.addEventListener('app:ready', () => run(true), { once: true });
  document.getElementById('btnMoveTopFiles')?.addEventListener('click', () => run(false));
}
