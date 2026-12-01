import { describe, it, expect } from 'vitest';
import { checkUserNote, appendNoteToPayload, cleanTerm, isLongSelection, MAX_NOTE_NAME } from '../userNote';

const note = (vector: number[]) => ({ id: 'n1', name: 'term', definition: 'text', vector });

describe('checkUserNote', () => {
  it('trims text and accepts a finite vector', () => {
    expect(checkUserNote({ name: ' a ', definition: ' b ', vector: [0.1, 0.2] })).toEqual({ ok: true, name: 'a', definition: 'b' });
  });
  it('rejects an empty term or text', () => {
    expect(checkUserNote({ name: ' ', definition: 'b', vector: [1] })).toEqual({ ok: false, errorCode: 'error_user_note_empty' });
    expect(checkUserNote({ name: 'a', definition: '', vector: [1] })).toEqual({ ok: false, errorCode: 'error_user_note_empty' });
  });
  it('rejects a term that is too long', () => {
    expect(checkUserNote({ name: 'a'.repeat(MAX_NOTE_NAME + 1), definition: 'b', vector: [1] })).toEqual({ ok: false, errorCode: 'error_user_note_too_long' });
  });
  it('rejects a missing, empty or non-finite vector', () => {
    for (const vector of [undefined, [], [NaN], ['x']]) {
      expect(checkUserNote({ name: 'a', definition: 'b', vector })).toEqual({ ok: false, errorCode: 'error_user_note_no_vector' });
    }
  });
});

describe('appendNoteToPayload', () => {
  it('starts a new file with the model name', () => {
    const out = appendNoteToPayload(null, note([1, 2]), 'model-x');
    expect(out?.model).toBe('model-x');
    expect(out?.entities).toHaveLength(1);
    expect(out?.entities[0]).toMatchObject({ id: 'n1', name: 'term', definition: 'text', category: 'user_note' });
  });
  it('appends to the stored notes and keeps the stored model', () => {
    const first = appendNoteToPayload(null, note([1, 2]), 'model-x')!;
    const second = appendNoteToPayload(first, { ...note([3, 4]), id: 'n2' }, 'model-y')!;
    expect(second.entities.map((e: any) => e.id)).toEqual(['n1', 'n2']);
    expect(second.model).toBe('model-x');
  });
  it('refuses a vector of another length', () => {
    const first = appendNoteToPayload(null, note([1, 2]), 'model-x')!;
    expect(appendNoteToPayload(first, note([1, 2, 3]), 'model-x')).toBeNull();
  });
});

describe('cleanTerm', () => {
  it('removes surrounding brackets and punctuation', () => {
    expect(cleanTerm('(Knowledge)')).toBe('Knowledge');
    expect(cleanTerm(' \u300c\u57cb\u3081\u8fbc\u307f\u300d\u3002')).toBe('\u57cb\u3081\u8fbc\u307f');
    expect(cleanTerm('(LLM),')).toBe('LLM');
  });
  it('keeps symbols that belong to a word and inner punctuation', () => {
    expect(cleanTerm('C++')).toBe('C++');
    expect(cleanTerm('C#')).toBe('C#');
    expect(cleanTerm('a, b')).toBe('a, b');
  });
  it('returns the selection when nothing else is left', () => {
    expect(cleanTerm('()')).toBe('()');
  });
});

describe('isLongSelection', () => {
  it('treats a word or a short phrase as short', () => {
    expect(isLongSelection('Knowledge')).toBe(false);
    expect(isLongSelection('(LLM)')).toBe(false);
    expect(isLongSelection('embedding model')).toBe(false);
    expect(isLongSelection('dictionary (Knowledge).')).toBe(false);
  });
  it('treats a long text or several lines as long', () => {
    expect(isLongSelection('It reflects the search results of your own dictionary.')).toBe(true);
    expect(isLongSelection('a'.repeat(41))).toBe(true);
    expect(isLongSelection('one\ntwo')).toBe(true);
  });
});
