/** Pure rules for the notes a user adds from a selection (used by src/main/engine/userNotes.ts). */

export const MAX_NOTE_NAME = 200;
export const MAX_NOTE_TEXT = 4000;

export interface UserNoteInput {
  name: string;
  definition: string;
  vector: number[];
  modelId?: string;
}

export type UserNoteCheck =
  | { ok: true; name: string; definition: string }
  | { ok: false; errorCode: string };

/** Pure check of one note from the renderer: text is trimmed and bounded, the vector is a finite, non-empty number list. */
export function checkUserNote(input: unknown): UserNoteCheck {
  const n = input as Partial<UserNoteInput> | null;
  const name = typeof n?.name === 'string' ? n.name.trim() : '';
  const definition = typeof n?.definition === 'string' ? n.definition.trim() : '';
  if (!name || !definition) return { ok: false, errorCode: 'error_user_note_empty' };
  if (name.length > MAX_NOTE_NAME || definition.length > MAX_NOTE_TEXT) return { ok: false, errorCode: 'error_user_note_too_long' };
  const v = n?.vector;
  if (!Array.isArray(v) || v.length === 0 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) {
    return { ok: false, errorCode: 'error_user_note_no_vector' };
  }
  return { ok: true, name, definition };
}

/** Pure: the file text after one note is added. Returns null when the vector length differs from the notes already stored. */
export function appendNoteToPayload(
  payload: any,
  note: { id: string; name: string; definition: string; vector: number[] },
  modelId?: string
): { entities: any[]; model?: string } | null {
  const entities: any[] = Array.isArray(payload?.entities) ? payload.entities.slice() : [];
  const first = entities[0]?.vector;
  if (Array.isArray(first) && first.length !== note.vector.length) return null;
  entities.push({
    id: note.id,
    name: note.name,
    reading: '',
    definition: note.definition,
    code: '',
    synonyms: [],
    category: 'user_note',
    facet: 'F.user_note',
    vector: note.vector
  });
  const model = typeof payload?.model === 'string' ? payload.model : modelId;
  return { ...(model ? { model } : {}), entities };
}

// Brackets, quotes and sentence punctuation around a selected word; "+", "#" and the like are part of a word and stay
const EDGE = /^[\s()（）[\]「」『』【】{}<>＜＞"'“”‘’,.、。:;：；!?！？]+|[\s()（）[\]「」『』【】{}<>＜＞"'“”‘’,.、。:;：；!?！？]+$/g;

/** The term proposed from a selection: the text without surrounding brackets and punctuation (the selection itself when nothing is left). */
export function cleanTerm(selected: string): string {
  const trimmed = String(selected ?? '').trim();
  const cleaned = trimmed.replace(EDGE, '');
  return cleaned || trimmed;
}

export const LONG_SELECTION_CHARS = 40;

/** A selection that is a passage rather than a word or phrase (more than the limit, or several lines; a final full stop alone does not make it long): it is shown as a quote and the user names the note. */
export function isLongSelection(selected: string): boolean {
  const text = String(selected ?? '').trim();
  return text.length > LONG_SELECTION_CHARS || text.includes('\n');
}
