// Where a chosen candidate goes: over the searched words (the selection may have been widened to whole words),
// without the punctuation, symbols and spaces at the edges
import { UNSPACED } from '../../shared/words';

const same = (a, b) => ['startLineNumber', 'startColumn', 'endLineNumber', 'endColumn'].every((key) => a?.[key] === b?.[key]);

/** True while the document is the one that was searched, so the widened range still points at the same words */
export function isUntouched(target, editor = window.monacoEditorInstance) {
  return Boolean(target) && editor?.getModel?.() === target.model && target.model.getVersionId() === target.version;
}

/**
 * Selects the searched words before an insert, so no half word stays behind.
 * WHY only while the selection is the searched one: a selection made since then is what the user wants replaced
 */
export function selectSearchedRange(target, editor = window.monacoEditorInstance) {
  if (isUntouched(target, editor) && same(editor.getSelection(), target.from)) editor.setSelection(target.to);
}

const LEAD = /^[\s\p{P}\p{S}]*/u;
const TRAIL = /[\s\p{P}\p{S}]*$/u;
// e.g. "U.S." or "e.g.": the last dot is part of the word
const DOTTED = /\p{L}\.\p{L}$/u;
const SEVERAL_WORDS = /[\s、。，！？]/u;
const DICTIONARY_KINDS = ['sense', 'named', 'partial', 'similar'];

// How many characters of an edge the inserted text brings itself (the "#" of "C#"), so they are not doubled
function doubled(edge, partOfLength, brings) {
  for (let n = edge.length; n > 0; n--) {
    const part = partOfLength(n);
    if (!/\s/u.test(part) && brings(part)) return n;
  }
  return 0;
}

/** Which part of the selected string [start, end) is replaced, and by what */
export function planInsert(selected, text, item = {}) {
  const lead = selected.match(LEAD)[0];
  const rest = selected.slice(lead.length);
  let trail = rest.match(TRAIL)[0];
  let core = rest.slice(0, rest.length - trail.length);
  // WHY: a selection of only symbols is what the user wants replaced
  if (!core) return { start: 0, end: selected.length, text };
  if (trail.startsWith('.') && DOTTED.test(core)) {
    core += '.';
    trail = trail.slice(1);
  }
  const start = lead.length;
  const end = start + core.length;
  // WHY the 'named' test: a script without spaces does not show where one word ends
  const several = SEVERAL_WORDS.test(core)
    || (item.kind === 'named' && UNSPACED.test(core) && core !== item.name && core.includes(item.name));
  // WHY after, not over: one dictionary word must not wipe out several words. The AI suggestion (no such kind) is a rewrite
  if (several && DICTIONARY_KINDS.includes(item.kind) && !/\s/u.test(text.trim())) {
    return { start: end, end, text: `${UNSPACED.test(core) ? '' : ' '}${text}` };
  }
  return {
    start: start - doubled(lead, (n) => lead.slice(-n), (part) => text.startsWith(part)),
    end: end + doubled(trail, (n) => trail.slice(0, n), (part) => text.endsWith(part)),
    text
  };
}

/** planInsert for a range of the document: the range to replace and the text to put there */
export function insertPlan(model, range, text, item) {
  if (!model?.getOffsetAt || !range) return { range, text };
  const selected = model.getValueInRange(range);
  if (!selected) return { range, text };
  const plan = planInsert(selected, text, item);
  const offset = model.getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn });
  const from = model.getPositionAt(offset + plan.start);
  const to = model.getPositionAt(offset + plan.end);
  return { range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column }, text: plan.text };
}

/**
 * Narrows the editor's selection to what a candidate replaces and returns the text to insert.
 * WHY apart from insertTextIntoEditor: paste and cut share it and must take the selection as it is
 */
export function selectInsertRange(text, item, editor = window.monacoEditorInstance) {
  const plan = insertPlan(editor?.getModel?.(), editor?.getSelection?.(), text, item);
  if (plan.range) editor.setSelection(plan.range);
  return plan.text;
}
