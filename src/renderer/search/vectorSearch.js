/**
 * The only caller of engineAPI.search (shared/search.ts): one selection makes one request, and the sidebar, the menu
 * chips and the in-editor widget show the same answer.
 */
import { removeContextMenu } from '../editor/ui/contextMenuManager.js';
import { readStorage } from '../core/storage.js';
import { STORAGE_KEYS, DEFAULTS } from '../core/constants.js';
import {
  initSearchUi,
  setVectorIconActive,
  getSearchLimit,
  getMinScore,
  showSearching,
  renderAnswer,
  scrollToResultsStart
} from './searchUi.js';
import { dictionarySettings, loadedDictionarySignature, WEIGHTS_CHANGED_EVENT } from './dictionaryWeights.js';
import { SLOT_FILTERS_CHANGED_EVENT } from './slotFilters.js';
import { initLocalAiWorker } from './searchLocalAi.js';
import { fetchAiSuggestions } from './searchProviders.js';
import { showMonacoWidget } from './searchWidget.js';
import { knowledgeSources, canUseEmbedding } from '../core/aiAccess.js';
import { adapterRegistry } from './adapterRegistry.js';
import { widenToWords } from '../../shared/words';

/** Characters of the document sent on each side of the selection (the bound of shared/search.ts) */
export const CONTEXT_CHARS = 10000;
/** Fired on window when something that shapes an answer changed, so the last search is sent again */
export const SEARCH_INPUTS_CHANGED_EVENT = 'app:searchInputsChanged';

const CLOUD_PROVIDERS = ['gemini', 'claude', 'openai'];
const SETTING_IDS = ['numMinScore', 'modalMinScoreInput', 'selSearchLimit', 'modalLimitSelect'];

let sequence = 0;
// The newest request sent: a second ask with the same selection and values gets the same answer
let newest = null;
// Raised when a dictionary or the model changed: the same values may now give another answer
let epoch = 0;
// What the sidebar shows or is waiting for
let shown = null;
let shownTicket = 0;
let resendTimer = null;
// The last LLM vector asked for, by text and vectorizer
let lastEmbedding = null;

/** What one request is made of, apart from the text: read at the moment of sending */
function currentValues(paid) {
  const setUp = readStorage(STORAGE_KEYS.AI_SETUP_COMPLETED) === 'true';
  const sources = setUp ? knowledgeSources() : { vector: false, llm: false };
  const vectorizerId = adapterRegistry.getActiveVectorizerId();
  const llmEmbed = vectorizerId.startsWith('llm-embed-') && sources.llm;
  const generatorId = adapterRegistry.getActiveGeneratorId();
  return {
    limit: getSearchLimit(),
    useVectors: llmEmbed ? paid : setUp && canUseEmbedding(),
    minSimilarity: getMinScore(),
    dictionaries: dictionarySettings(),
    // WHY paid: a right-click only fills chips, so it must not spend an LLM call on a vector
    llmVectorizer: llmEmbed && paid ? vectorizerId : null,
    // The cloud suggestion stands beside the dictionary results; with an LLM as embedding source there is none
    suggestionProvider: !llmEmbed && sources.llm && CLOUD_PROVIDERS.includes(generatorId) ? generatorId : null
  };
}

const keyOfInput = (input) => JSON.stringify([input.text, input.before, input.after]);

// WHY kept: the service is paid, and a change of a filter asks for the same text again
function embed(text, vectorizerId) {
  const key = JSON.stringify([vectorizerId, text]);
  if (lastEmbedding?.key === key) return lastEmbedding.promise;
  // WHY the promise is kept, not the vector: two asks at the same time share one call
  const promise = (async () => adapterRegistry.getActiveVectorizer().encode(text))();
  lastEmbedding = { key, promise };
  // WHY a failure is not kept: asking again must try again
  promise.catch(() => {
    if (lastEmbedding?.promise === promise) lastEmbedding = null;
  });
  return promise;
}

async function send(input, values) {
  const { llmVectorizer, suggestionProvider, ...request } = values;
  if (llmVectorizer) {
    try {
      request.vector = await embed(input.text, llmVectorizer);
    } catch (err) {
      console.warn('[vectorSearch] LLM embedding failed; searching without vectors:', err);
      request.useVectors = false;
    }
  }
  try {
    const response = await window.engineAPI.search({ ...input, ...request });
    return response ?? { success: false, error: 'No answer' };
  } catch (err) {
    console.warn('[vectorSearch] search failed:', err);
    return { success: false, error: String(err?.message || err) };
  }
}

/** The response for this selection, or null when a newer request replaced it */
function ask(input, values) {
  const key = JSON.stringify([keyOfInput(input), values, loadedDictionarySignature(), epoch]);
  if (newest?.key === key) return newest.promise;
  const seq = ++sequence;
  const promise = send(input, values).then((response) => {
    // WHY a failed or dropped answer is not kept: asking again must try again
    if ((!response.success || response.superseded) && newest?.key === key) newest = null;
    return seq === sequence && !response.superseded ? response : null;
  });
  newest = { key, promise };
  return promise;
}

function bounded({ text, before = '', after = '' }) {
  return { text: String(text ?? '').slice(0, CONTEXT_CHARS), before: before.slice(-CONTEXT_CHARS), after: after.slice(0, CONTEXT_CHARS) };
}

/**
 * Searches for a selection and shows the answer in the sidebar. Sent at once: the search process drops older requests.
 * Resolves to the answer, or null when it is not the newest one (or the search failed).
 */
export async function searchSelection(selection, { resend = false } = {}) {
  const input = bounded(selection);
  const values = currentValues(true);
  const ticket = ++shownTicket;
  const suggestionKey = JSON.stringify([keyOfInput(input), values.suggestionProvider]);
  const sameSuggestion = shown?.suggestionKey === suggestionKey;
  const state = {
    input,
    // WHY beside the input: it stays in the page, the request holds only text
    target: selection.target,
    suggestionKey,
    suggestion: sameSuggestion ? shown.suggestion : null,
    suggestionPromise: sameSuggestion ? shown.suggestionPromise : null,
    pending: null
  };
  const isNewSelection = !shown || keyOfInput(shown.input) !== keyOfInput(input);
  shown = state;
  // A re-send keeps the list on screen until the new one is there
  if (!resend && isNewSelection) showSearching();
  if (values.suggestionProvider && !state.suggestionPromise) {
    state.suggestionPromise = fetchAiSuggestions(input.text, values.suggestionProvider).catch(() => null);
  }
  state.pending = ask(input, values);
  let response = await state.pending;
  // WHY once more: another request took the place of the newest sidebar search, which would stay on its skeleton
  if (ticket === shownTicket && !response) {
    state.pending = ask(input, values);
    response = await state.pending;
  }
  if (ticket !== shownTicket || !response) return null;
  renderAnswer(response, state.suggestion, state.target);
  // WHY not on a re-send: the user is at a filter or a setting then, and the view must not move away from it
  if (!resend) scrollToResultsStart();
  // WHY after the render: the dictionary results do not wait for the cloud
  state.suggestionPromise?.then((suggestion) => {
    if (!suggestion || shown?.suggestionKey !== suggestionKey) return;
    shown.suggestion = suggestion;
    if (ticket === shownTicket) renderAnswer(response, suggestion, state.target);
  });
  return response.success ? response : null;
}

/** The answer for a selection without showing it (menu chips). Null when there is none */
export async function peekSelection(selection) {
  // WHY the wait: a new request would make the search process drop the one the sidebar is waiting for.
  // WHY a loop: the sidebar may have asked again while this waited
  let waited;
  do {
    waited = shown?.pending;
    await waited;
  } while (shown?.pending !== waited);
  const response = await ask(bounded(selection), currentValues(false));
  return response?.success ? response : null;
}

/** Sends the last sidebar search again with the values of now */
export function resendLastSearch() {
  epoch++;
  // WHY a tick later: the sidebar and settings-page fields are copied onto each other by listeners of the same event
  if (resendTimer) clearTimeout(resendTimer);
  resendTimer = setTimeout(() => {
    resendTimer = null;
    if (shown) void searchSelection({ ...shown.input, target: shown.target }, { resend: true });
  }, 0);
}

/**
 * The selection with its surroundings, when the text is the editor's own selection; else the text alone.
 * An edge inside a word is widened to the word, for the search only; `target` then says what an insert replaces
 */
export function selectionWithContext(text, editor = window.monacoEditorInstance) {
  const alone = { text, before: '', after: '' };
  const model = editor?.getModel?.();
  const range = editor?.getSelection?.();
  if (!model?.getOffsetAt || !range) return alone;
  const selected = model.getValueInRange(range);
  if (selected.trim() !== String(text).trim()) return alone;
  const startOffset = model.getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn });
  const endOffset = model.getOffsetAt({ lineNumber: range.endLineNumber, column: range.endColumn });
  // WHY by range: a long document is never read as a whole
  const rangeOf = (from, to) => {
    const a = model.getPositionAt(Math.max(0, from));
    const b = model.getPositionAt(Math.max(0, to));
    return { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column };
  };
  const between = (from, to) => model.getValueInRange(rangeOf(from, to));
  const before = between(startOffset - CONTEXT_CHARS, startOffset);
  const after = between(endOffset, endOffset + CONTEXT_CHARS);
  const wide = widenToWords(before + selected + after, before.length, before.length + selected.length);
  const head = before.length - wide.start;
  const tail = wide.end - before.length - selected.length;
  if (head === 0 && tail === 0) return { text, before, after };
  return {
    text: before.slice(wide.start) + text + after.slice(0, tail),
    before: between(startOffset - head - CONTEXT_CHARS, startOffset - head),
    after: between(endOffset + tail, endOffset + tail + CONTEXT_CHARS),
    target: { model, version: model.getVersionId(), from: range, to: rangeOf(startOffset - head, endOffset + tail) }
  };
}

export function initVectorSearch() {
  initSearchUi();
  initLocalAiWorker();

  for (const name of [SEARCH_INPUTS_CHANGED_EVENT, WEIGHTS_CHANGED_EVENT, SLOT_FILTERS_CHANGED_EVENT]) {
    window.addEventListener(name, resendLastSearch);
  }
  // WHY delegated: the settings page fields may be drawn after this runs
  const onSetting = (e) => { if (SETTING_IDS.includes(e.target?.id)) resendLastSearch(); };
  document.addEventListener('input', onSetting);
  document.addEventListener('change', onSetting);

  document.addEventListener('click', () => removeContextMenu());
  document.addEventListener('contextmenu', (e) => {
    // context menu manager logic
    if (window.activeContextMenu && !window.activeContextMenu.contains(e.target)) {
      removeContextMenu();
    }
  });
}

export function triggerSearchAndRender(query, editor) {
  setVectorIconActive(true);

  // Auto-collapse Guideline and Knowledge cards to maximize results space
  const glCard = document.getElementById('guidelineModuleCard');
  if (glCard) glCard.classList.add('collapsed');
  const knCard = document.getElementById('knowledgeModuleCard');
  if (knCard) knCard.classList.add('collapsed');

  return searchSelection(selectionWithContext(query, editor));
}

export async function triggerMonacoVectorSearch(query, selectionRange, targetEditor, monacoInstance) {
  // WHY before the search: the document may change while it runs
  const { target } = selectionWithContext(query, targetEditor);
  const answer = await triggerSearchAndRender(query, targetEditor);
  if (!answer) return;
  const items = [...answer.words, ...answer.similar];
  if (items.length > 0) showMonacoWidget(items, selectionRange, targetEditor, monacoInstance, target);
}
