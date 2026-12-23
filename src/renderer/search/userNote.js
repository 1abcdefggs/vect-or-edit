import { updateSemanticStateDisplay } from './dictionary.js';
import { resendLastSearch } from './vectorSearch.js';
import { refreshLinter } from '../editor/editorManager.js';

/**
 * Adds one note (a selected term plus the user's information) to the Knowledge.
 * The main process makes its vector and stores it in the user notes slot.
 * @returns {Promise<{ ok: true, noteCount: number, totalCount: number } | { ok: false, errorCode: string }>}
 */
export async function addUserNote(name, definition) {
  const cleanName = String(name || '').trim();
  const cleanText = String(definition || '').trim();
  if (!cleanName || !cleanText) return { ok: false, errorCode: 'error_user_note_empty' };
  if (!window.engineAPI?.addUserNote) return { ok: false, errorCode: 'error_user_note_embed' };

  const res = await window.engineAPI.addUserNote({ name: cleanName, definition: cleanText });
  if (!res?.success) return { ok: false, errorCode: res?.errorCode || 'error_user_note_embed' };

  await updateSemanticStateDisplay();
  // WHY explicit: replacing a note leaves the counts as they were
  resendLastSearch();
  refreshLinter();
  return { ok: true, noteCount: res.noteCount ?? 0, totalCount: res.totalCount ?? 0 };
}
