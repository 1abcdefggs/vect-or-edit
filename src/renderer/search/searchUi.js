import { icons } from '../core/icons.js';
import { readStorage } from '../core/storage.js';
import { i18n, t } from '../core/i18n.js';
import { STORAGE_KEYS } from '../core/constants.js';
import { insertTextIntoEditor } from '../editor/editorManager.js';
import { resolveItemCode, resolveItemTitle, shownScore, percentText } from './searchUtils.js';
import { escapeHtml } from '../core/escape.js';
import { selectSearchedRange, selectInsertRange } from './searchTarget.js';
import { dictionaryLabel } from './dictionaryNames.js';
import { aiManager } from '../core/aiStateManager.js';
import { FULL_METADATA_EVENT, isFullMetadataOn } from './fullMetadataSetting.js';
import { parseMinScore } from './minScoreSetting.js';

// Number of loaded knowledge slots, pushed by dictionary.js after each state read (0 until the first read)
let loadedSlotCount = 0;
// Of those, the slots whose vectors fit the selected embedding model (the rest are left out of the vector index)
let usableSlotCount = 0;

export function setLoadedSlotCount(count, usable = count) {
  loadedSlotCount = count;
  usableSlotCount = usable;
}

// Why the list is empty: no knowledge file is set, the EMBED switch is off, the model is not ready,
// every dictionary was made for another model, or nothing matched
function emptyStateKey() {
  if (loadedSlotCount === 0) return 'no_slots_hint';
  const state = aiManager.getState();
  if (!state.embed) return 'embed_off_hint';
  if (!state.embedConfigured) return 'embed_not_ready_hint';
  if (usableSlotCount === 0) return 'slots_all_excluded_hint';
  return 'vector_no_match';
}

let currentResults = [];
// The answer on screen ({ response, suggestion, target }), kept so a display setting can draw it again
let view = null;

export function getResultsListEl() {
  return typeof document !== 'undefined' ? document.getElementById('vectorResultsList') : null;
}

export function getIconVectorEl() {
  return typeof document !== 'undefined' ? document.getElementById('iconNeuroContainer') : null;
}

/**
 * Brings the start of the results to the top of the sidebar's scroll area.
 * WHY scrollTop and not scrollIntoView: that one also moves the outer containers
 */
export function scrollToResultsStart() {
  const list = getResultsListEl();
  const area = list?.closest?.('.sidebar-scroll');
  if (!area) return;
  // The results begin with their tool row (JSON copy), which stands above the list
  const start = document.getElementById('resultsTools') || list;
  const top = area.scrollTop + start.getBoundingClientRect().top - area.getBoundingClientRect().top;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  area.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
}

export function setVectorIconActive(active) {
  const iconEl = getIconVectorEl();
  if (iconEl) {
    if (active) {
      iconEl.classList.add('active');
    } else {
      iconEl.classList.remove('active');
    }
  }
}

export function getSearchLimit() {
  const sel = document.getElementById('selSearchLimit');
  return sel ? (parseInt(sel.value, 10) || 5) : 5;
}

/** The user's threshold (0-1); null: automatic */
export function getMinScore() {
  return parseMinScore(document.getElementById('numMinScore')?.value);
}

export function getSkeletonLoadingHtml(label) {
  return `
    <div class="loading-state">
      <div class="loading-header">
        <div class="spinner" role="status" title="${escapeHtml(label || i18n.vector_computing || 'Vectorizing...')}" aria-label="${escapeHtml(label || i18n.vector_computing || 'Vectorizing...')}"></div>
      </div>
      <div class="neural-glow-line"></div>
    </div>
  `;
}

/** The wait for a new answer */
export function showSearching() {
  view = null;
  currentResults = [];
  const resultsList = getResultsListEl();
  if (resultsList) resultsList.innerHTML = getSkeletonLoadingHtml();
  const btnCopyAll = document.getElementById('btnCopyAllResults');
  if (btnCopyAll) btnCopyAll.style.display = 'none';
}

let showFullMetadata = isFullMetadataOn();

// Field names ticked in the field list (shown on every card even when Full Meta is off)
const selectedMetaFields = new Set((() => {
  try { return JSON.parse(readStorage(STORAGE_KEYS.META_FIELDS) || '[]'); } catch { return []; }
})());

export function reRenderWithCurrentResults() {
  if (view) renderAnswer(view.response, view.suggestion, view.target);
}

export function initSearchUi() {
  if (typeof document === 'undefined') return;

  document.getElementById('btnCopyAllResults')?.addEventListener('click', () => {
    if (currentResults.length > 0) {
      const rawJsonStr = JSON.stringify(currentResults, null, 2);
      navigator.clipboard.writeText(rawJsonStr);

      const btn = document.getElementById('btnCopyAllResults');
      if (btn) {
        const originalText = btn.innerHTML;
        btn.innerHTML = icons.checkGreen;
        setTimeout(() => { btn.innerHTML = originalText; }, 1500);
      }
    }
  });

  window.addEventListener('app:resultDescLinesChanged', reRenderWithCurrentResults);
  window.addEventListener('app:resultTitleLinesChanged', reRenderWithCurrentResults);
  // Drawn again from the answer on screen: no new search is needed for a name
  window.addEventListener('app:dictionaryNamesChanged', reRenderWithCurrentResults);

  // Both switches (settings page and sidebar) are wired in settingsFacade.js; the cards follow the stored value
  window.addEventListener(FULL_METADATA_EVENT, (e) => {
    showFullMetadata = Boolean(e.detail?.on);
    reRenderWithCurrentResults();
  });

}

// Knowledge items come from imported files, so every value is escaped (escapeHtml) before it goes into HTML.
// Buttons get listeners after rendering: the CSP allows no inline handlers.
function copyCardJson(btn, item) {
  try {
    navigator.clipboard.writeText(JSON.stringify(item, null, 2));
    const originalHtml = btn.innerHTML;
    btn.innerHTML = icons.checkGreen;
    setTimeout(() => {
      btn.innerHTML = originalHtml;
    }, 1500);
  } catch (err) {
    console.warn('Copy failed:', err);
  }
}

const RESERVED_KEYS = new Set(['id', 'code', 'key', '@id', 'name', 'title', 'label', 'prefLabel', 'term', 'text', 'score', 'vector', 'description', 'comment', 'summary', 'definition', 'metadata', 'breakdown', 'synonyms', 'kind', 'slotId', 'probability', 'category', 'insertText', 'provider']);
// Shown only with Full Meta or when ticked, like every other field; listed here so the order on the card is fixed
const LAYER_IDS = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9'];
// Fields the user does not read on a card: engine bookkeeping
const HIDDEN_FIELDS = new Set(['inEditor', 'idx', 'layer', 'layerName']);

// Flattened [key, value] pairs of an item's metadata, in the order the format gives them
function collectMetaFields(r) {
  const parts = [];
  const push = (k, v) => {
    if (HIDDEN_FIELDS.has(k) || v === undefined || v === null || v === '') return;
    if (Array.isArray(v)) { if (v.length) parts.push([k, v.join(', ')]); return; }
    if (typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) push(`${k}.${sk}`, sv); return; }
    parts.push([k, String(v)]);
  };
  for (const [k, v] of Object.entries(r.metadata || {})) push(k, v);
  for (const [k, v] of Object.entries(r)) if (!RESERVED_KEYS.has(k)) push(k, v);
  return parts;
}

// One checkbox per field name found in the current results (plus any ticked earlier), so each field can be shown on its own
function renderMetaFieldChecks(results) {
  const box = document.getElementById('metaFieldChecks');
  if (!box) return;
  const names = new Set(selectedMetaFields);
  for (const r of results || []) for (const [k] of collectMetaFields(r)) names.add(k);
  box.replaceChildren();
  box.style.display = names.size ? 'flex' : 'none';
  for (const name of [...names].sort()) {
    const label = document.createElement('label');
    label.style.cssText = 'display: flex; align-items: center; gap: 4px; font-size: var(--fs-11); color: var(--text-muted); cursor: pointer; user-select: none;';
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = showFullMetadata || selectedMetaFields.has(name);
    chk.disabled = showFullMetadata;
    chk.style.cssText = 'accent-color: var(--accent-color, #818cf8); cursor: pointer;';
    chk.addEventListener('change', () => {
      if (chk.checked) selectedMetaFields.add(name); else selectedMetaFields.delete(name);
      try { localStorage.setItem(STORAGE_KEYS.META_FIELDS, JSON.stringify([...selectedMetaFields])); } catch { /* storage unavailable */ }
      reRenderWithCurrentResults();
    });
    const text = document.createElement('span');
    text.textContent = name;
    label.append(chk, text);
    box.append(label);
  }
}

// Kind of an item, from the scheme in a v2 concept id ("c:ui-setting:x" -> "ui-setting"); the label comes from the dictionary
function resolveKindLabel(code) {
  const m = /^c:([^:]+):/.exec(code || '');
  if (!m) return '';
  const key = 'result_kind_' + m[1].replace(/-/g, '_');
  const label = t(key);
  return label && label !== key ? label : m[1];
}

// 'vect_result_desc_lines': 1 or 2 lines of description on a card (2 by default)
function getResultDescLines() {
  try { return readStorage(STORAGE_KEYS.RESULT_DESC_LINES) === '1' ? '1' : '2'; } catch { return '2'; }
}

// 'vect_result_title_lines': '1' | '2' | '3' | 'full' (2 by default); 'full' shows the whole heading
function getResultTitleLines() {
  try {
    const v = readStorage(STORAGE_KEYS.RESULT_TITLE_LINES);
    return ['1', '3', 'full'].includes(v) ? v : '2';
  } catch { return '2'; }
}

// The score breakdown of a dictionary result (04-04 L10-2): dictionary and source show, the numbers open on demand
function renderBreakdown(b, slotId) {
  const signed = (v) => `${v < 0 ? '' : '+'}${v.toFixed(1)}`;
  const details = LAYER_IDS
    .filter((id) => b.layers?.[id])
    .sort((a, z) => b.layers[z] - b.layers[a])
    .map((id) => `${t(`breakdown_layer_${id}`)} ${signed(b.layers[id])}`);
  if (typeof b.similarity === 'number') details.push(t('breakdown_raw', { value: (b.similarity * 100).toFixed(1) }));
  if (b.rankBefore !== b.rankAfter) details.push(t('breakdown_rank', { before: b.rankBefore, after: b.rankAfter }));
  if (typeof b.margin === 'number') details.push(t('breakdown_margin', { value: b.margin.toFixed(2) }));
  const separator = `<span aria-hidden="true">${escapeHtml(t('breakdown_separator'))}</span>`;
  const line = (parts) => parts.map((p) => `<span>${escapeHtml(p)}</span>`).join(separator);
  const source = line([t('breakdown_source', { name: b.source || t('breakdown_source_none') })]);
  let origin = source;
  if (b.dictionary) {
    const { text, file } = dictionaryLabel(slotId, b.dictionary);
    const label = b.weight === 1
      ? t('breakdown_dictionary', { name: text })
      : t('breakdown_dictionary_weighted', { name: text, weight: b.weight.toFixed(1) });
    origin = `<span title="${escapeHtml(file)}">${escapeHtml(label)}</span>${separator}${source}`;
  }
  // WHY a native details element: closed by default and keyboard reachable without script
  const detailsHtml = details.length
    ? `<details class="result-card__details"><summary>${escapeHtml(t('breakdown_details'))}</summary><div title="${escapeHtml(t('breakdown_tip'))}">${line(details)}</div></details>`
    : '';
  return `<div class="result-card__breakdown"><div>${origin}</div>${detailsHtml}</div>`;
}

function renderSingleCard(r, index) {
  const title = resolveItemTitle(r);
  const code = resolveItemCode(r);
  const desc = r.definition || r.description || '';
  const score = shownScore(r);
  const scorePct = score === null ? 0 : Math.round(score * 100);
  const synonyms = Array.isArray(r.synonyms) ? r.synonyms.join(', ') : '';
  let metadataHtml = '';

  // "Full Meta" shows every field; otherwise only the fields ticked in the field list
  const visibleParts = collectMetaFields(r).filter(([k]) => showFullMetadata || selectedMetaFields.has(k));

  if (visibleParts.length > 0) {
    metadataHtml = `<div class="metadata-grid" style="margin-top: 6px; padding-top: 6px; border-top: var(--border-width) solid var(--border-color); display: grid; user-select: text; cursor: text; grid-template-columns: max-content 1fr; align-items: start; column-gap: 12px; row-gap: 3px;">`;
    for (const [k, v] of visibleParts) {
      metadataHtml += `<div class="item-subtitle" style="font-size: var(--fs-12); line-height: 1.35; color: var(--text-muted); font-weight: 600;">${escapeHtml(k)}</div>`
        + `<div class="item-subtitle" style="font-size: var(--fs-12); line-height: 1.35; color: var(--text-muted); min-width: 0; overflow-wrap: anywhere;">${escapeHtml(v)}</div>`;
    }
    metadataHtml += `</div>`;
  }

  // An AI suggestion inserts its answer; the name and id on the card are only labels (they must never reach the document)
  const insertPayload = typeof r.insertText === 'string' ? r.insertText : title;
  const btnInsertText = escapeHtml(t('btn_insert'));
  const kind = resolveKindLabel(r.id) || resolveKindLabel(r.code);

  const scoreTip = r.kind === 'sense' ? ` title="${escapeHtml(t('result_probability_tip'))}"` : '';
  const scoreHtml = score === null ? '' : `<span class="similarity-score result-card__score"${scoreTip}>${escapeHtml(percentText(score))}</span>`;
  const labels = [kind, r.category].filter(Boolean).map((label) => `<span class="result-card__kind">${escapeHtml(label)}</span>`).join('');
  // The labels and the ID share one row; the ID is hidden until hover or focus, but keeps its space so the card does not jump
  const metaRowHtml = (labels || code)
    ? `<div class="result-card__meta">${labels}${code ? `<span class="item-code result-card__id" title="${escapeHtml(code)}">${escapeHtml(code)}</span>` : ''}</div>`
    : '';

  return `
    <div class="result-card vector-widget-card result-card--compact" data-result-index="${index}" data-insert-text="${escapeHtml(insertPayload)}">
      <div class="score-progress-bar" style="width: ${scorePct}%;"></div>
      <div class="card-header result-card__header">
        <div class="result-card__main">
          ${title ? `<span class="item-title result-card__title" data-lines="${getResultTitleLines()}" title="${escapeHtml(title)}">${escapeHtml(title)}</span>` : ''}
          ${scoreHtml}
        </div>
        <div class="result-card__actions">
          <button type="button" class="btn-item-insert" title="${btnInsertText}">${btnInsertText}</button>
          <button type="button" class="btn-item-copy-json" title="${escapeHtml(t('btn_copy_json'))}">${icons.copy}</button>
        </div>
      </div>
      <div class="result-card__body">
        ${desc ? `<div class="item-desc result-card__desc" data-lines="${getResultDescLines()}" title="${escapeHtml(desc)}">${escapeHtml(desc)}</div>` : ''}
        ${synonyms ? `<div class="item-subtitle result-card__synonyms" style="font-size: var(--fs-12); color: var(--text-muted); overflow-wrap: anywhere;">${escapeHtml(synonyms)}</div>` : ''}
        ${metadataHtml}
        ${r.breakdown ? renderBreakdown(r.breakdown, r.slotId) : ''}
      </div>
      ${metaRowHtml}
    </div>`;
}

const WORDS_HEADINGS = { sense: 'results_meanings', named: 'results_words_in_selection', partial: 'results_words_containing' };

function renderSection(headingKey, items, renderedItems) {
  if (items.length === 0) return '';
  return `
    <div class="inspector-collapsible-section open">
      <div class="inspector-section-header">
        <span class="inspector-section-title" style="display: flex; align-items: center;">
          <span class="material-symbols-outlined" style="font-size: var(--icon-text-size);">format_list_numbered</span>
          <span>${escapeHtml(t(headingKey))}</span>
          <span class="inspector-section-badge">${items.length}</span>
        </span>
        <span class="inspector-arrow" style="display: flex; align-items: center;">
          ${icons.chevronDown}
        </span>
      </div>
      <div class="inspector-section-body">
        ${items.map((r) => renderSingleCard(r, renderedItems.push(r) - 1)).join('')}
      </div>
    </div>`;
}

// Guideline rules come from a file, so the severity and the message are escaped
function renderAlerts(alerts) {
  return (alerts || []).map((a) => {
    const severity = String(a.severity || 'Warning');
    const color = severity === 'Error' ? '#ef4444' : '#f59e0b';
    return `<div class="semantic-alert semantic-alert--${escapeHtml(severity.toLowerCase())}" style="border-left:3px solid ${color};padding:6px 10px;margin:4px 0;border-radius:4px;background:rgba(0,0,0,0.25);font-size:var(--fs-12);">
      <span>[${escapeHtml(severity)}]</span> ${escapeHtml(a.message)}
    </div>`;
  }).join('');
}

// Why there are no vector results, said above the list
function noteKey(vectors) {
  if (vectors === 'not-ready') return 'embed_not_ready_hint';
  if (vectors === 'no-engine') return 'vector_engine_missing_hint';
  if (vectors === 'no-dictionary') return loadedSlotCount === 0 ? 'no_slots_hint' : 'slots_all_excluded_hint';
  // With EMBED off the results are text matches only; say so, so the list is not read as meaning
  return vectors === 'off' ? 'embed_text_match_note' : '';
}

/** Draws one search response (shared/search.ts), with the cloud suggestion on top when there is one */
export function renderAnswer(response, suggestion = null, target = undefined) {
  view = { response, suggestion, target };
  const words = response.words || [];
  const similar = response.similar || [];
  currentResults = [...(suggestion ? [suggestion] : []), ...words, ...similar];
  renderMetaFieldChecks(currentResults);

  const resultsList = getResultsListEl();
  if (!resultsList) return;

  setVectorIconActive(currentResults.length > 0);
  const btnCopyAll = document.getElementById('btnCopyAllResults');
  if (btnCopyAll) btnCopyAll.style.display = currentResults.length > 0 ? 'inline-flex' : 'none';

  const noteHtml = (key) => `<div class="embed-off-note" style="color: var(--text-muted); font-size: var(--fs-11); line-height: 1.5; padding: 2px 6px 6px;">${escapeHtml(t(key))}</div>`;
  let note = response.success ? noteKey(response.vectors) : '';
  let body = '';
  const renderedItems = [];

  if (currentResults.length === 0) {
    // WHY the engine first: without it, no other reason for an empty list can be acted on
    const emptyKey = !response.success ? 'search_failed'
      : response.vectors === 'no-engine' && loadedSlotCount > 0 ? 'vector_engine_missing_hint'
      : response.vectors === 'used' && getMinScore() !== null ? 'filter_none_above_threshold'
        : emptyStateKey();
    // Not ready, or no dictionary fits the model: say where to fix it, in one click
    const fixable = [emptyKey, note].some((k) => k === 'embed_not_ready_hint' || k === 'slots_all_excluded_hint');
    if (note === emptyKey) note = '';
    body = `<div class="empty-state" data-i18n="${emptyKey}">${escapeHtml(t(emptyKey))}</div>`
      + (fixable ? `<button type="button" class="empty-state__action" data-open-ai-settings>${escapeHtml(t('btn_open_settings'))}</button>` : '');
  } else {
    if (suggestion) body += renderSingleCard(suggestion, renderedItems.push(suggestion) - 1);
    body += renderSection(WORDS_HEADINGS[words[0]?.kind] || 'results_meanings', words, renderedItems);
    body += renderSection('results_similar', similar, renderedItems);
  }
  resultsList.innerHTML = renderAlerts(response.alerts) + (note ? noteHtml(note) : '') + body;

  resultsList.querySelector('[data-open-ai-settings]')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('app:openSettings', { detail: { tab: 'tabAiSearch' } }));
  });
  resultsList.querySelectorAll('.inspector-section-header').forEach((header) => {
    header.addEventListener('click', () => header.parentElement.classList.toggle('open'));
  });

  // The Insert button inserts into the editor; the copy button copies the item as JSON.
  // WHY not the card itself: a click for reading must not change the document
  const cards = resultsList.querySelectorAll('.vector-widget-card');
  cards.forEach(c => {
    c.querySelector('.btn-item-insert')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const text = c.getAttribute('data-insert-text');
      if (!text) return;
      selectSearchedRange(target);
      insertTextIntoEditor(selectInsertRange(text, renderedItems[Number(c.getAttribute('data-result-index'))]));
    });
    c.querySelector('.btn-item-copy-json')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const item = renderedItems[Number(c.getAttribute('data-result-index'))];
      if (item) copyCardJson(e.currentTarget, item);
    });
  });
}
