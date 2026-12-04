/**
 * @api-source electron: app
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-11-27 (app.getPath only; no deprecated API)
 */
import path from 'node:path';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { app } from 'electron';
import { dataRoot } from '../storageRoots';
import { knowledgeSlots } from './knowledgeManager';
import { checkUserNote, appendNoteToPayload, type UserNoteInput } from '../../shared/userNote';

/** The one Knowledge slot that holds what the user adds from a selection in the editor. */
export const USER_NOTES_FILE = 'user-notes.json';

export function userNotesPath(): string {
  return path.join(dataRoot(), USER_NOTES_FILE);
}

async function readNotesFile(file: string): Promise<any> {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(await fsPromises.readFile(file, 'utf-8'));
  } catch {
    return null;
  }
}

/** Adds the slot for the notes file to the Knowledge list when it is not there yet. Returns the slot. */
export function ensureUserNotesSlot(file: string, itemCount: number) {
  let slot = knowledgeSlots.find((s) => s.filePath === file);
  if (!slot) {
    slot = { id: `slot_user_notes_${Date.now()}`, name: USER_NOTES_FILE, filePath: file, itemCount };
    knowledgeSlots.push(slot);
  } else {
    slot.itemCount = itemCount;
  }
  return slot;
}

/** At startup: a notes file saved earlier becomes a Knowledge slot again (the index is built when the model is announced). */
export async function restoreUserNotesSlot(): Promise<void> {
  const file = userNotesPath();
  const payload = await readNotesFile(file);
  const count = Array.isArray(payload?.entities) ? payload.entities.length : 0;
  if (count > 0) ensureUserNotesSlot(file, count);
}

/** Writes one note into the notes file (atomic replace) and registers the slot. */
export async function saveUserNote(input: UserNoteInput): Promise<{ ok: true; count: number } | { ok: false; errorCode: string }> {
  const checked = checkUserNote(input);
  if (!checked.ok) return checked;
  const file = userNotesPath();
  const payload = await readNotesFile(file);
  const id = `user_note_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const next = appendNoteToPayload(payload, { id, name: checked.name, definition: checked.definition, vector: input.vector }, input.modelId);
  if (!next) return { ok: false, errorCode: 'error_user_note_dim_mismatch' };
  const tmp = `${file}.tmp`;
  await fsPromises.writeFile(tmp, JSON.stringify(next), 'utf-8');
  await fsPromises.rename(tmp, file);
  ensureUserNotesSlot(file, next.entities.length);
  return { ok: true, count: next.entities.length };
}
