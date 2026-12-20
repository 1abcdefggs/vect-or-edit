import { removeContextMenu } from '../editor/ui/contextMenuManager.js';
import { readStorage } from '../core/storage.js';
import { getQuickMatches } from './dictionary.js';
import { applySlotFilters } from './slotFilters.js';
import { filterAndRank } from './dictionaryWeights.js';
import { STORAGE_KEYS, TIMINGS, DEFAULTS } from '../core/constants.js';

import { 
  initSearchUi, 
  resetVectorSearchResultsUi, 
  setVectorIconActive, 
  getSearchLimit, 
  getMinScore,
  getResultsListEl,
  getSkeletonLoadingHtml,
  renderResults,
  getCurrentResults
} from './searchUi.js';

import { initLocalAiWorker, isLocalAiReadyState, getVectorFromWorker } from './searchLocalAi.js';
import { fetchAiSuggestions } from './searchProviders.js';
import { showMonacoWidget } from './searchWidget.js';
import { knowledgeSources, canUseEmbedding } from '../core/aiAccess.js';
import { adapterRegistry } from './adapterRegistry.js';

let debounceTimer = null;
let backendTimer = null;

export { setVectorIconActive };

export function resetVectorSearchResults() {
  resetVectorSearchResultsUi(debounceTimer, backendTimer);
  debounceTimer = null;
  backendTimer = null;
}

export function initVectorSearch() {
  initSearchUi();
  initLocalAiWorker(getCurrentResults);
  
  document.addEventListener('click', () => removeContextMenu());
  document.addEventListener('contextmenu', (e) => {
    // context menu manager logic
    if (window.activeContextMenu && !window.activeContextMenu.contains(e.target)) {
      removeContextMenu();
    }
  });
}

export function triggerSearchAndRender(query) {
  setVectorIconActive(true);
  
  // Auto-collapse Guideline and Knowledge cards to maximize results space
  const glCard = document.getElementById('guidelineModuleCard');
  if (glCard) glCard.classList.add('collapsed');
  const knCard = document.getElementById('knowledgeModuleCard');
  if (knCard) knCard.classList.add('collapsed');

  const limit = getSearchLimit();
  const minScore = getMinScore();
  const provider = readStorage(STORAGE_KEYS.AI_PROVIDER) || DEFAULTS.AI_PROVIDER;

  const quickResults = applySlotFilters(getQuickMatches(query, limit), minScore);
  const resultsList = getResultsListEl();
  if (quickResults.length > 0) {
    renderResults(quickResults, true);
  } else if (resultsList) {
    resultsList.innerHTML = getSkeletonLoadingHtml();
  }

  if (backendTimer) clearTimeout(backendTimer);
  backendTimer = setTimeout(async () => {
    try {
      const isAiSetup = readStorage(STORAGE_KEYS.AI_SETUP_COMPLETED) === 'true';
      if (!isAiSetup) {
        renderResults(quickResults, false);
        return;
      }

      // Gate: the dictionary search above always runs; vector search needs Embedding ON,
      // and cloud suggestions need LLM ON. With both off, the dictionary result is final.
      const sources = knowledgeSources();
      if (!sources.vector && !sources.llm) {
        renderResults(quickResults, false);
        return;
      }

      const vectorizerId = adapterRegistry.getActiveVectorizerId();
      const generatorId  = adapterRegistry.getActiveGeneratorId();

      // --- LLM-as-Embedding path ---
      if (vectorizerId.startsWith('llm-embed-') && sources.llm) {
        const vectorizer = adapterRegistry.getActiveVectorizer();
        try {
          const vector = await vectorizer.encode(query);
          const queryLimit = Math.max(limit, 8);
          const response = await window.engineAPI.searchVector(vector, queryLimit);
          if (response?.success && Array.isArray(response.data) && response.data.length > 0) {
            // Thresholds and the limit on the raw similarity first, then the weights reorder what is left (04-04 L10-1)
            const filtered = filterAndRank(response.data, minScore, limit);
            renderResults(filtered.length > 0 ? filtered : quickResults, false, response.data, quickResults);
            return;
          }
        } catch (err) {
          console.warn('[vectorSearch] LLM-Embedding failed, falling back to quick results:', err);
        }
        renderResults(quickResults, false);
        return;
      }

      // --- Cloud LLM suggestion path (gemini / claude / openai) ---
      // It stands in for the embedding model while that is off, and sits on top of the vector results while both are on
      let suggestion = null;
      if (sources.llm && (generatorId === 'gemini' || generatorId === 'openai' || generatorId === 'claude')) {
        suggestion = await fetchAiSuggestions(query, generatorId);
      }

      // --- Local Embedding + Rust HNSW path ---
      if (sources.vector && vectorizerId === 'local' && window.engineAPI?.searchVector && isLocalAiReadyState()) {
        const vectorizer = adapterRegistry.getActiveVectorizer();
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Timeout')), TIMINGS.WORKER_TIMEOUT_MS)
        );
        const vector = await Promise.race([vectorizer.encode(query), timeoutPromise]);
        const queryLimit = Math.max(limit, 8);
        const response = await window.engineAPI.searchVector(vector, queryLimit);
        if (response?.success && Array.isArray(response.data) && response.data.length > 0) {
          // Thresholds and the limit on the raw similarity first, then the weights reorder what is left (04-04 L10-1)
          const filtered = filterAndRank(response.data, minScore, limit);
          // Nothing at or above the threshold: show the text matches only, never weaker vector results
          const shown = filtered.length > 0 ? filtered : quickResults;
          const withSuggestion = (list) => (suggestion ? [suggestion, ...list] : list);
          renderResults(withSuggestion(shown), false, withSuggestion(response.data), withSuggestion(quickResults));
          return;
        }
      }

      renderResults(suggestion ? [suggestion, ...quickResults] : quickResults, false);
    } catch (err) {
      console.warn('AI suggestion fallback used:', err);
      renderResults(quickResults, false);
    }
  }, TIMINGS.SEARCH_DEBOUNCE_MS);
}

export function triggerMonacoVectorSearch(query, selectionRange, targetEditor, monacoInstance) {
  triggerSearchAndRender(query);

  // Same thresholds as the sidebar's text matches (WHY: the widget must not show what the sidebar hides)
  const quickResults = applySlotFilters(getQuickMatches(query, 5), getMinScore());
  if (quickResults && quickResults.length > 0) {
    showMonacoWidget(quickResults, selectionRange, targetEditor, monacoInstance);
  }

  if (debounceTimer) clearTimeout(debounceTimer);

  debounceTimer = setTimeout(async () => {
    try {
      const isAiSetup = readStorage(STORAGE_KEYS.AI_SETUP_COMPLETED) === 'true';
      if (!isAiSetup) return;

      // Gate: the widget's vector search follows the Embedding switch, not the LLM
      if (!canUseEmbedding()) return;

      // Guard: Only proceed if the local model is fully downloaded and ready
      if (adapterRegistry.getActiveVectorizerId() === 'local' && window.engineAPI && window.engineAPI.searchVector && isLocalAiReadyState()) {
        const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500));
        const vector = await Promise.race([getVectorFromWorker(query), timeoutPromise]);
        // Ask for as many candidates as the sidebar does, so the filters have something to cut from
        const limit = getSearchLimit();
        const response = await window.engineAPI.searchVector(vector, Math.max(limit, 8));
        if (response.success && response.data.length > 0) {
          const filtered = filterAndRank(response.data, getMinScore(), limit);
          // Nothing passes the filters: keep the text matches already shown, never weaker vector hits
          if (filtered.length > 0) showMonacoWidget(filtered, selectionRange, targetEditor, monacoInstance);
        }
      }

      if (window.engineAPI?.querySemantics) {
        let context;
        if (targetEditor) {
          try {
            const sel = targetEditor.getSelection();
            const model = targetEditor.getModel();
            if (sel && model) {
              const ctxRange = {
                startLineNumber: Math.max(1, sel.startLineNumber - 3),
                startColumn: 1,
                endLineNumber: Math.min(model.getLineCount(), sel.endLineNumber + 3),
                endColumn: model.getLineMaxColumn(Math.min(model.getLineCount(), sel.endLineNumber + 3))
              };
              context = model.getValueInRange(ctxRange);
            }
          } catch { /* ignore */ }
        }

        const semRes = await window.engineAPI.querySemantics(query, context);

        if (semRes?.success && semRes.data) {
          const { alerts = [], matches = [] } = semRes.data;

          if (alerts.length > 0) {
            const panel = document.getElementById('vectorResultsList');
            if (panel) {
              const alertHtml = alerts.map(a => `
                <div class="semantic-alert semantic-alert--${(a.severity || 'warning').toLowerCase()}" style="border-left:3px solid ${a.severity === 'Error' ? '#ef4444' : '#f59e0b'};padding:6px 10px;margin:4px 0;border-radius:4px;background:rgba(0,0,0,0.25);font-size:var(--fs-12);">
                  <span>[${a.severity}]</span> ${a.message}
                </div>`).join('');
              panel.insertAdjacentHTML('afterbegin', alertHtml);
            }
          }

          if (matches.length > 0) {
            const notInWidget = matches.filter(m => !quickResults.some(q => q.id === m.id));
            if (notInWidget.length > 0) {
              showMonacoWidget(notInWidget, selectionRange, targetEditor, monacoInstance);
            }
          }
        }
      }
    } catch (err) {
      console.warn('Vector computation skipped/timed out, using fast results:', err);
    }
  }, 300);
}
