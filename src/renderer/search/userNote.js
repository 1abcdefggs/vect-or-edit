import { getVectorFromWorker } from './searchLocalAi.js';
import { getActiveModelId } from './embeddingModels.js';
import { setKnowledgeItems, updateSemanticStateDisplay } from './dictionary.js';
import { resetVectorSearchResults } from './vectorSearch.js';
import { refreshLinter } from '../editor/editorManager.js';

/** The text that is embedded for one note: the term and its information, as a stored passage. */
export function noteEmbeddingText(name, definition) {
  return `${name}: ${definition}`;
}

/**
 * Adds one note (a selected term plus the user's information) to the Knowledge.
 * The vector is made here with the selected embedding model; the main process stores it in the user notes slot.
 * @returns {Promise<{ ok: true, noteCount: number, totalCount: number } | { ok: false, errorCode: string }>}
 */
export async function addUserNote(name, definition) {
  const cleanName = String(name || '').trim();
  const cleanText = String(definition || '').trim();
  if (!cleanName || !cleanText) return { ok: false, errorCode: 'error_user_note_empty' };
  if (!window.engineAPI?.addUserNote) return { ok: false, errorCode: 'error_user_note_embed' };

  let vector;
  try {
    vector = await getVectorFromWorker(noteEmbeddingText(cleanName, cleanText), 15000, 'passage');
  } catch {
    return { ok: false, errorCode: 'error_user_note_embed' };
  }
  if (!Array.isArray(vector) || vector.length === 0) return { ok: false, errorCode: 'error_user_note_no_vector' };

  const res = await window.engineAPI.addUserNote({ name: cleanName, definition: cleanText, vector, modelId: getActiveModelId() });
  if (!res?.success) return { ok: false, errorCode: res?.errorCode || 'error_user_note_embed' };

  if (res.data) setKnowledgeItems(res.data);
  await updateSemanticStateDisplay();
  resetVectorSearchResults();
  refreshLinter();
  return { ok: true, noteCount: res.noteCount ?? 0, totalCount: res.totalCount ?? 0 };
}
