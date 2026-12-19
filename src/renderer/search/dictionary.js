import { resetVectorSearchResults } from './vectorSearch.js';
import { refreshLinter } from '../editor/editorManager.js';
import { icons } from '../core/icons.js';
import { i18n, t } from '../core/i18n.js';
import { confirmClose } from '../ui/notifications/closeGuard.js';
import { setLoadedSlotCount } from './searchUi.js';
import { getActiveModelId, getEmbeddingModel } from './embeddingModels.js';
import { getSlotFilter, setSlotFilter } from './slotFilters.js';
import { WEIGHT_DEFAULT, WEIGHT_MAX, WEIGHT_MIN, getDictionaryWeight, hasDictionaryWeight, setDictionaryWeight, setWeightSlots } from './dictionaryWeights.js';
import { widenSidebarForDictionary } from '../ui/layout/sidebarResizer.js';
import { showToast } from '../ui/notifications/toastManager.js';
import { setSettingRowLocked, setDictionaryCount } from '../ui/settings/settingsLocks.js';
import { versionConflicts, decideSlots } from '../../shared/slotCompat';

/** The version line of one slot row; a second loaded version of the same name is said in text, not by colour */
function slotVersionNote(slot, conflictingNames) {
  const version = slot.version?.knowledgeVersion;
  const parts = [version ? t('dictionary_version', { version }) : t('dictionary_version_unknown')];
  if (conflictingNames.includes(slot.name)) parts.push(t('dictionary_version_conflict'));
  return parts.join(' · ');
}

export const allKnowledgeItems = [];
export const allDictEntries = [];

// A translation, or the English fallback when the key is missing (t() returns the key itself then)
function slotText(key, fallback) {
  const value = t(key);
  return value && value !== key ? value : fallback;
}

// Why a dictionary is not (fully) in the vector search, from the compatibility the main process worked out; '' when nothing to say
function slotCompatNote(slot) {
  const c = slot?.compat;
  if (!c) return '';
  if (c.state === 'excluded') {
    const key = c.reason === 'space-mismatch' ? 'slot_compat_space' : c.reason === 'dim-mismatch-mixed' ? 'slot_compat_mixed' : c.reason === 'dim-inconsistent' ? 'slot_compat_inner' : c.reason === 'no-vectors' ? 'slot_compat_empty' : c.reason === 'truncation-off' ? 'slot_compat_trunc_off' : 'slot_compat_dim';
    return slotText(key, 'Left out of vector search');
  }
  if (c.state === 'unreadable') {
    const key = c.reason === 'missing' ? 'slot_unreadable_missing' : c.reason === 'locked' ? 'slot_unreadable_locked' : 'slot_unreadable_format';
    return slotText(key, 'Cannot be read: not in use');
  }
  if (c.state === 'approximate') return slotText('slot_compat_approx', 'Approximate: vectors are cut');
  if (c.state === 'unverified') return slotText('slot_compat_unverified', 'Embedding model not recorded');
  return '';
}

// The domain of each loaded dictionary, read once from its header and kept by slot id ('' when unknown)
const slotDomainCache = new Map();

function slotDomain(slot) {
  return slotDomainCache.get(slot.id) || '';
}

async function loadSlotDomain(slot) {
  if (slotDomainCache.has(slot.id)) return slotDomainCache.get(slot.id);
  let domain = '';
  try {
    const res = await window.engineAPI.getSlotInfo(slot.id);
    domain = res?.success && res.header?.domain ? String(res.header.domain) : '';
  } catch (err) {
    domain = '';
  }
  slotDomainCache.set(slot.id, domain);
  return domain;
}

// The header of one dictionary (domain, version, dimension, ...), as a small table. Entries are never shown.
async function renderSlotInfo(container, slot) {
  container.textContent = '';
  const note = document.createElement('div');
  note.style.cssText = 'color: var(--text-muted); margin-bottom: 4px;';
  container.appendChild(note);

  let res;
  try {
    res = await window.engineAPI.getSlotInfo(slot.id);
  } catch (err) {
    res = { success: false, error: String(err) };
  }
  if (!res?.success) {
    note.textContent = res?.error || slotText('kb_info_failed', 'Could not read this dictionary.');
    return;
  }
  if (res.encrypted) {
    note.textContent = slotText('kb_info_encrypted', 'Encrypted (VENC). Load it with its password to see the header.');
  } else {
    note.textContent = slotText('kb_info_note', 'Header only. The entries are not shown here.');
  }

  // Every header field the file carries, under the name the dictionary format gives it (nothing is picked or hidden here)
  const h = res.header || {};
  const fmtValue = (v) => {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  };
  const rows = res.encrypted ? [
    [slotText('kb_info_items', 'Items'), res.itemCount],
  ] : [
    ...Object.keys(h).map((key) => [key, fmtValue(h[key])]),
    [slotText('kb_info_items', 'Items'), res.itemCount],
  ];

  const table = document.createElement('table');
  table.style.cssText = 'width: 100%; border-collapse: collapse;';
  rows.forEach(([label, value]) => {
    const tr = document.createElement('tr');
    const th = document.createElement('td');
    th.style.cssText = 'color: var(--text-muted); padding: 2px 8px 2px 0; white-space: nowrap; vertical-align: top;';
    th.textContent = label;
    const td = document.createElement('td');
    td.style.cssText = 'padding: 2px 0; word-break: break-word;';
    td.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
    tr.appendChild(th);
    tr.appendChild(td);
    table.appendChild(tr);
  });
  container.appendChild(table);

  // Why the file is in or out of the vector search: its model, the selected model, and the state (after the header rows)
  const c = slot.compat;
  if (c && (c.kbModel || c.modelId)) {
    const dim = (m, d) => (m ? `${m}${d ? ` (${d})` : ''}` : '—');
    const extra = [
      [slotText('kb_info_file_model', 'Model of this file'), dim(c.kbModel, c.kbDimension)],
      [slotText('kb_info_selected_model', 'Selected model'), dim(c.modelId, c.modelDimension)],
      [slotText('kb_info_state', 'State'), slotCompatNote(slot) || slotText('kb_info_state_ok', 'In use')],
    ];
    extra.forEach(([label, value]) => {
      const tr = document.createElement('tr');
      const th = document.createElement('td');
      th.style.cssText = 'color: var(--text-muted); padding: 2px 8px 2px 0; white-space: nowrap; vertical-align: top;';
      th.textContent = label;
      const td = document.createElement('td');
      td.style.cssText = 'padding: 2px 0; word-break: break-word;';
      td.textContent = value;
      tr.appendChild(th);
      tr.appendChild(td);
      table.appendChild(tr);
    });
  }
}

function katakanaToHiragana(src) {
  return typeof src === 'string' ? src.replace(/[\u30a1-\u30f6]/g, m => String.fromCharCode(m.charCodeAt(0) - 0x60)) : '';
}
function hiraganaToKatakana(src) {
  return typeof src === 'string' ? src.replace(/[\u3041-\u3096]/g, m => String.fromCharCode(m.charCodeAt(0) + 0x60)) : '';
}

export function setKnowledgeItems(kbItems) {
  allKnowledgeItems.length = 0;
  allDictEntries.length = 0;

  if (Array.isArray(kbItems)) {
    allKnowledgeItems.push(...kbItems);
    for (const item of kbItems) {
      const title = item.title || item.name || item.label || item.prefLabel || item.term || item.text || item.id || '';
      const code = item.code || item.id || item.key || item['@id'] || '';
      const desc = item.description || item.comment || item.summary || item.definition || '';
      const kana = item.name_kana || item.metadata?.name_kana || '';
      const hira = katakanaToHiragana(kana || title);
      const kata = hiraganaToKatakana(kana || title);

      allDictEntries.push({
        item: {
          id: code || title,
          title: title,
          subtitle: desc || code,
          code: code,
          kana: kana,
          hira: hira,
          kata: kata
        },
        note: desc,
        isQuick: true
      });
    }
  }
}

/** The settings page's Guidelines and Knowledge cards say in text whether anything is loaded (not only by colour) */
// Empty collection cards show their explanation as a hover tooltip on the card header (no visible list).
// The header's own tooltip is kept as the base and restored once the card has content.
function setCardHoverHint(card, hintKeys) {
  const header = card?.querySelector('.semantic-module-header');
  if (!header) return;
  if (header.dataset.baseTitle === undefined) header.dataset.baseTitle = header.title;
  header.title = hintKeys ? hintKeys.map((key) => t(key)).join('\n') : header.dataset.baseTitle;
}

/** Guidelines | Knowledge tabs of the Collection: one part's body shows at a time */
function setSidebarTab(name) {
  const band = document.getElementById('sidebarCollectionBand');
  if (!band) return;
  band.classList.toggle('tab-knowledge', name === 'knowledge');
  band.classList.toggle('tab-guideline', name !== 'knowledge');
  document.querySelectorAll('[data-sidebar-tab]').forEach((b) => {
    const on = b.dataset.sidebarTab === name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
}

let lastSidebarSlotCount = -1;

// Info panels: slots whose header is open (kept across re-renders), and slots added since the last render (opened once)
const openInfoSlotIds = new Set();
const pendingInfoSlotIds = new Set();
const knownSlotIds = new Set();
let slotIdsSeeded = false;

/**
 * While an Info panel is open the dictionary list shows it whole: the list's own height cap (inline in the HTML) is lifted,
 * and it comes back when every panel is closed. Read from the DOM, so a panel of a removed dictionary never counts.
 */
function fitSlotListToOpenInfo(listEl) {
  if (!listEl) return;
  if (listEl.dataset.baseMaxHeight === undefined) listEl.dataset.baseMaxHeight = listEl.style.maxHeight;
  listEl.style.maxHeight = listEl.querySelector('[data-slot-info]:not([hidden])') ? 'none' : listEl.dataset.baseMaxHeight;
}

function trackAddedSlots(slots) {
  const ids = new Set(slots.map((s) => s.id));
  // The first render only records what is loaded at start; later new ids were added in this session
  if (slotIdsSeeded) ids.forEach((id) => { if (!knownSlotIds.has(id)) pendingInfoSlotIds.add(id); });
  knownSlotIds.forEach((id) => { if (!ids.has(id)) knownSlotIds.delete(id); });
  ids.forEach((id) => knownSlotIds.add(id));
  slotIdsSeeded = true;
}

function renderSettingsCollectionStatus(state) {
  document.querySelectorAll('[data-sidebar-tab]').forEach((b) => {
    b.onclick = () => setSidebarTab(b.dataset.sidebarTab);
  });
  // The tab follows the dictionaries: Knowledge opens when one is loaded; a manual choice holds until the count changes
  const slotCount = state?.slots?.length || 0;
  trackAddedSlots(state?.slots || []);
  // An empty card has nothing to fold: its minus button is hidden (the add button stays)
  const goal = state?.activeGoal;
  const hasGuideline = Boolean(goal) && ((Array.isArray(goal.rules) && goal.rules.length > 0) || Boolean(goal.template?.default_text));
  document.getElementById('guidelineModuleCard')?.classList.toggle('no-items', !hasGuideline);
  document.getElementById('knowledgeModuleCard')?.classList.toggle('no-items', slotCount === 0);
  if (slotCount !== lastSidebarSlotCount) {
    lastSidebarSlotCount = slotCount;
    setSidebarTab(slotCount > 0 ? 'knowledge' : 'guideline');
  }
  const rules = Array.isArray(state?.activeGoal?.rules) ? state.activeGoal.rules.length : 0;
  const guidelineText = state?.activeGoal
    ? t('settings_guideline_status_set', { count: rules })
    : t('settings_guideline_status_none');
  const guidelineEl = document.getElementById('settingsCollectionGuidelineStatus');
  if (guidelineEl) guidelineEl.textContent = guidelineText;
  // The Linter checks the document against the guideline rules, so it is locked while no rules are loaded
  const hasRules = Array.isArray(state?.activeGoal?.rules) && state.activeGoal.rules.length > 0;
  setSettingRowLocked('modalLinterSelect', !hasRules);
  setDictionaryCount(state?.slots?.length || 0);
  const count = state?.slots?.length || 0;
  const knowledgeText = count > 0
    ? t('settings_knowledge_status_set', { count })
    : t('settings_knowledge_status_none');
  const knowledgeEl = document.getElementById('settingsCollectionKnowledgeStatus');
  if (knowledgeEl) knowledgeEl.textContent = knowledgeText;

  setCardHoverHint(
    document.getElementById('knowledgeModuleCard'),
    count > 0 ? null : ['knowledge_hint_1', 'knowledge_hint_2', 'knowledge_hint_3']
  );

  // The dictionaries in use, one line each: name, item count, and the compatibility note when there is one
  const inUseEl = document.getElementById('knowledgeInUseList');
  if (inUseEl) {
    inUseEl.replaceChildren(...(state?.slots || []).map((slot) => {
      const li = document.createElement('li');
      const note = slotCompatNote(slot);
      li.textContent = `${slot.name} (${(slot.itemCount ?? 0).toLocaleString()})${note ? ` · ${note}` : ''}`;
      return li;
    }));
  }

  // The model in use: its dimensions, and how many loaded dictionaries can be searched with it
  const dimEl = document.getElementById('knowledgeEmbeddingModelDims');
  if (dimEl) {
    const dim = getEmbeddingModel(getActiveModelId())?.dim;
    dimEl.textContent = dim ? t('settings_model_dim_value', { dim }) : '';
  }
  const fitEl = document.getElementById('knowledgeDictionaryFit');
  if (fitEl) {
    const slots = state?.slots || [];
    const usable = slots.filter((s) => s.compat?.state === 'ok' || s.compat?.state === 'approximate').length;
    fitEl.textContent = slots.length > 0 ? t('settings_dictionary_fit', { usable, total: slots.length }) : '';
  }
}

/**
 * How many loaded dictionaries would be usable if modelId were the selected model. Uses the same pure rule as the main
 * process (decideSlots) on the facts each slot already reports; a slot without facts counts as not usable.
 */
export async function countDictionariesForModel(modelId) {
  const state = await window.engineAPI?.getSemanticState?.();
  const slots = (state?.slots || []).filter((s) => s.compat?.kbDimension);
  if (slots.length === 0) return { usable: 0, total: 0 };
  const model = getEmbeddingModel(modelId);
  const active = model ? { id: model.id, dimensions: model.dim } : null;
  const facts = slots.map((s) => ({
    header: { model: s.compat.kbModel },
    dimension: s.compat.kbDimension,
    innerMismatch: s.compat.reason === 'dim-inconsistent',
  }));
  const decision = decideSlots(facts, active, true);
  const usable = decision.verdicts.filter((v) => v.inIndex).length;
  return { usable, total: slots.length };
}

export async function updateSemanticStateDisplay() {
  const btnInsertTemplate = document.getElementById('btnInsertTemplate');
  const slotsListEl = document.getElementById('knowledgeSlotsList');

  if (!window.engineAPI?.getSemanticState) {
    renderSettingsCollectionStatus(null);
    return;
  }

  try {
    const state = await window.engineAPI.getSemanticState();
    renderSettingsCollectionStatus(state);

    // 1. Update Profile Display (Guideline vs Preset Adaptive View)
    if (state?.activeGoal) {
      const g = state.activeGoal;
      const ruleCount = Array.isArray(g.rules) ? g.rules.length : 0;
      const hasTemplate = Boolean(g.template?.default_text);
      const isGuideline = ruleCount > 0;

      const profileIconEl = document.getElementById('profileIcon');
      const profileHeaderLabelEl = document.getElementById('profileHeaderLabel');

      if (profileIconEl) {
        profileIconEl.textContent = '';
      }
      if (profileHeaderLabelEl) {
        // A file with a template but no rules is a Guideline too: one name on screen
        profileHeaderLabelEl.textContent = t('active_guideline_preset_label');
      }

      const btnResetGoal = document.getElementById('btnResetGoal');
      if (btnResetGoal) {
        btnResetGoal.style.display = 'inline-flex';
      }
      if (btnInsertTemplate) {
        btnInsertTemplate.style.display = hasTemplate ? 'inline-flex' : 'none';
      }
    } else {
      const btnResetGoal = document.getElementById('btnResetGoal');
      if (btnResetGoal) btnResetGoal.style.display = 'none';
      if (btnInsertTemplate) btnInsertTemplate.style.display = 'none';
    }

    // Guideline card: while no guideline is loaded, the card's header tooltip says what it is for
    setCardHoverHint(
      document.getElementById('guidelineModuleCard'),
      state?.activeGoal ? null : ['guideline_hint_1', 'guideline_hint_2', 'guideline_hint_3']
    );

    // Toggle Clear All Slots button & Search Filters Container
    const btnClearAllSlots = document.getElementById('btnClearAllSlots');
    const searchFiltersContainer = document.getElementById('searchFiltersContainer');
    const hasSlots = (state?.slots && state.slots.length > 0);
    const slots = state?.slots || [];
    setLoadedSlotCount(slots.length, slots.filter((s) => s.compat?.state !== 'excluded').length);
    setWeightSlots(slots);

    // "Unload All" only makes sense with two or more files; with one file the row's X is the way
    if (btnClearAllSlots) {
      btnClearAllSlots.style.display = (state?.slots?.length ?? 0) >= 2 ? 'inline-flex' : 'none';
    }
    if (searchFiltersContainer) {
      searchFiltersContainer.style.display = hasSlots ? 'flex' : 'none';
    }

    // 2. Render Knowledge Slots (Matching Guideline UI/UX)
    const countBadgeEl = document.getElementById('knowledgeSlotsCountBadge');
    if (countBadgeEl) {
      const slotCount = state?.slots?.length || 0;
      countBadgeEl.textContent = `${slotCount} ${t('label_slots')}`;
    }

    if (slotsListEl) {
      slotsListEl.innerHTML = '';
      if (state?.slots?.length) {
        state.slots.forEach((slot, idx) => {
          const itemEl = document.createElement('div');
          itemEl.className = 'knowledge-slot-row';

          const leftContainer = document.createElement('div');
          leftContainer.style.cssText = 'display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1;';

          // The index only: the panel's heading already says these are knowledge slots
          const slotIndexBadge = document.createElement('span');
          slotIndexBadge.className = 'knowledge-slot-index';
          slotIndexBadge.textContent = `${idx + 1}`;

          const infoSpan = document.createElement('span');
          infoSpan.style.cssText = 'white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--success-color, #10b981);  font-size: var(--fs-12);';
          // The title is the dictionary's domain (from its header) when known, otherwise the file name
          infoSpan.textContent = slotDomain(slot) || slot.name;
          infoSpan.title = t('tip_slot_info', { n: idx + 1, path: slot.filePath, items: slot.itemCount.toLocaleString() });
          if (!slotDomainCache.has(slot.id)) {
            loadSlotDomain(slot).then((domain) => {
              if (domain && infoSpan.isConnected) infoSpan.textContent = domain;
            });
          }

          // Second line, under the name: the file name (its last part) and the item count, in a quiet colour
          const infoCol = document.createElement('div');
          infoCol.style.cssText = 'display: flex; flex-direction: column; min-width: 0;';
          const detailLine = document.createElement('span');
          detailLine.style.cssText = 'white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text-muted); font-size: var(--fs-10);';
          const itemLabel = slotText('label_items', 'items');
          const fileName = (slot.filePath || '').split(/[\\/]/).pop();
          detailLine.textContent = `${fileName} · ${slot.itemCount.toLocaleString()} ${itemLabel}`;
          const compatNote = slotCompatNote(slot);
          if (compatNote) {
            detailLine.textContent += ` · ${compatNote}`;
            detailLine.title = compatNote;
          }
          const versionNote = slotVersionNote(slot, versionConflicts(slots.map((s) => ({ name: s.name, knowledgeVersion: s.version?.knowledgeVersion }))));
          detailLine.textContent += ` · ${versionNote}`;
          infoCol.appendChild(infoSpan);
          infoCol.appendChild(detailLine);

          leftContainer.appendChild(slotIndexBadge);
          leftContainer.appendChild(infoCol);

          const rightContainer = document.createElement('div');
          rightContainer.style.cssText = 'display: flex; align-items: center; gap: 4px; flex-shrink: 0;';

          const btnDel = document.createElement('button');
          btnDel.className = 'toolbar-btn';
          btnDel.style.cssText = 'background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 2px 4px; font-size: var(--fs-12); line-height: 1; display: flex; align-items: center; justify-content: center; border-radius: 3px; transition: color 0.15s ease, background 0.15s ease;';
          btnDel.innerHTML = icons.delete || '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
          btnDel.title = t('tip_slot_unload', { name: slot.name });
          btnDel.addEventListener('mouseenter', () => {
            btnDel.style.color = '#ef4444';
            btnDel.style.background = 'rgba(239, 68, 68, 0.12)';
          });
          btnDel.addEventListener('mouseleave', () => {
            btnDel.style.color = 'var(--text-muted)';
            btnDel.style.background = 'transparent';
          });
          btnDel.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (await confirmClose('slot', { name: slot.name })) await removeKnowledgeSlot(slot.id);
          });

          rightContainer.appendChild(btnDel);

          // Info: the dictionary header (domain, version, dimension, ...) under the row, read on first open
          const btnInfo = document.createElement('button');
          btnInfo.type = 'button';
          btnInfo.className = 'toolbar-btn';
          btnInfo.style.cssText = 'background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 2px 4px; font-size: var(--fs-11); line-height: 1;';
          btnInfo.textContent = slotText('kb_info_btn', 'Info');
          btnInfo.title = slotText('kb_info_tip', 'Show the dictionary header');
          rightContainer.insertBefore(btnInfo, btnDel);

          // The info panel: opens by itself right after the file is added, stays open across re-renders, closes with its own button
          const detailsEl = document.createElement('div');
          detailsEl.style.cssText = 'padding: 6px 8px 8px 26px; font-size: var(--fs-11); color: var(--text-main);';
          detailsEl.dataset.slotInfo = '';
          const bodyEl = document.createElement('div');
          const showInfo = (open) => {
            detailsEl.hidden = !open;
            btnInfo.setAttribute('aria-expanded', String(open));
            if (open) openInfoSlotIds.add(slot.id); else openInfoSlotIds.delete(slot.id);
            if (open) renderSlotInfo(bodyEl, slot);
            fitSlotListToOpenInfo(slotsListEl);
          };
          const btnCloseInfo = document.createElement('button');
          btnCloseInfo.type = 'button';
          btnCloseInfo.className = 'toolbar-btn';
          btnCloseInfo.style.cssText = 'float: right; background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 0 4px; font-size: var(--fs-11);';
          btnCloseInfo.textContent = slotText('kb_info_close', 'Close');
          btnCloseInfo.title = slotText('kb_info_close_tip', 'Close the dictionary header');
          btnCloseInfo.addEventListener('click', (e) => { e.stopPropagation(); showInfo(false); });
          detailsEl.appendChild(btnCloseInfo);
          // Per-dictionary overrides: empty means the global Min and Limit apply to this dictionary
          const filterRow = document.createElement('div');
          filterRow.style.cssText = 'display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin: 4px 0;';
          const current = getSlotFilter(slot.id);
          const minLabel = document.createElement('span');
          minLabel.textContent = slotText('kb_slot_min', 'Min %');
          const minInput = document.createElement('input');
          minInput.type = 'number';
          minInput.min = '50';
          minInput.max = '99';
          minInput.placeholder = slotText('kb_slot_global', 'all');
          minInput.value = typeof current.minScore === 'number' ? String(Math.round(current.minScore * 100)) : '';
          minInput.style.cssText = 'width: 52px; font-size: var(--fs-11);';
          minInput.addEventListener('change', () => {
            const raw = minInput.value.trim();
            const pct = Number(raw);
            if (raw === '' || !Number.isFinite(pct) || pct < 50 || pct > 99) {
              setSlotFilter(slot.id, { minScore: null });
              minInput.value = '';
            } else {
              setSlotFilter(slot.id, { minScore: pct / 100 });
            }
          });
          const limitLabel = document.createElement('span');
          limitLabel.textContent = slotText('kb_slot_limit', 'Limit');
          const limitSelect = document.createElement('select');
          limitSelect.style.cssText = 'font-size: var(--fs-11);';
          [['', slotText('kb_slot_global', 'all')], ['5', '5'], ['10', '10'], ['20', '20']].forEach(([value, text]) => {
            const opt = document.createElement('option');
            opt.value = value;
            opt.textContent = text;
            limitSelect.appendChild(opt);
          });
          limitSelect.value = typeof current.limit === 'number' ? String(current.limit) : '';
          limitSelect.addEventListener('change', () => {
            setSlotFilter(slot.id, { limit: limitSelect.value === '' ? null : Number(limitSelect.value) });
          });
          // Per-dictionary weight (04-04 L10-1): orders the results only; empty means the default 1.0
          const weightLabel = document.createElement('span');
          weightLabel.textContent = t('kb_slot_weight');
          const weightInput = document.createElement('input');
          weightInput.type = 'number';
          weightInput.min = String(WEIGHT_MIN);
          weightInput.max = String(WEIGHT_MAX);
          weightInput.step = '0.1';
          weightInput.placeholder = WEIGHT_DEFAULT.toFixed(1);
          weightInput.value = hasDictionaryWeight(slot) ? String(getDictionaryWeight(slot)) : '';
          weightInput.title = t('kb_slot_weight_tip');
          weightInput.style.cssText = 'width: 52px; font-size: var(--fs-11);';
          weightLabel.title = weightInput.title;
          // A value outside 0.1-10 is not kept; the range is said in text next to the field
          const weightRange = document.createElement('span');
          weightRange.style.cssText = 'color: var(--text-muted); font-size: var(--fs-11);';
          weightRange.textContent = t('kb_slot_weight_range');
          weightRange.hidden = true;
          weightInput.addEventListener('change', () => {
            const typed = weightInput.value.trim();
            setDictionaryWeight(slot, typed);
            weightRange.hidden = typed === '' || hasDictionaryWeight(slot);
            weightInput.value = hasDictionaryWeight(slot) ? String(getDictionaryWeight(slot)) : '';
          });
          filterRow.append(minLabel, minInput, limitLabel, limitSelect, weightLabel, weightInput, weightRange);
          // A file that cannot be read has no lexicon id yet, so a weight set now would land on another key once it opens
          if (slot.compat?.state === 'unreadable') {
            weightInput.disabled = true;
            const weightReason = document.createElement('span');
            weightReason.style.cssText = 'color: var(--text-muted); font-size: var(--fs-11);';
            weightReason.textContent = t('kb_slot_weight_unreadable');
            filterRow.append(weightReason);
          }
          detailsEl.appendChild(filterRow);
          detailsEl.appendChild(bodyEl);
          btnInfo.addEventListener('click', (e) => {
            e.stopPropagation();
            showInfo(detailsEl.hidden);
          });
          const openNow = pendingInfoSlotIds.has(slot.id) || openInfoSlotIds.has(slot.id);
          pendingInfoSlotIds.delete(slot.id);
          detailsEl.hidden = !openNow;
          btnInfo.setAttribute('aria-expanded', String(openNow));
          if (openNow) {
            openInfoSlotIds.add(slot.id);
            renderSlotInfo(bodyEl, slot);
          }

          itemEl.appendChild(leftContainer);
          itemEl.appendChild(rightContainer);
          const wrapEl = document.createElement('div');
          wrapEl.style.cssText = 'display: flex; flex-direction: column;';
          wrapEl.appendChild(itemEl);
          wrapEl.appendChild(detailsEl);
          slotsListEl.appendChild(wrapEl);
        });
      }
      fitSlotListToOpenInfo(slotsListEl);
    }
  } catch (err) {
    console.warn("Failed to get semantic state:", err);
  }
}

function promptForPassword(filePath) {
  return new Promise((resolve) => {
    const filename = filePath.split(/[\\/]/).pop();
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;z-index:9999;backdrop-filter:blur(2px);';
    
    const modal = document.createElement('div');
    modal.style.cssText = 'background:var(--bg-card);border:var(--border-width) solid var(--border-color);border-radius:8px;padding:20px;width:320px;box-shadow:0 10px 25px rgba(0,0,0,0.3);display:flex;flex-direction:column;gap:15px;font-family:inherit;';
    
    const title = document.createElement('div');
    title.textContent = t('dict_enc_title');
    title.style.cssText = 'font-weight:600;color:var(--text-main);font-size:var(--fs-15);';
    
    const desc = document.createElement('div');
    desc.textContent = t('dict_enc_desc', { filename });
    desc.style.cssText = 'color:var(--text-muted);font-size:var(--fs-12);word-break:break-all;';
    
    const input = document.createElement('input');
    input.type = 'password';
    input.placeholder = t('dict_enc_placeholder');
    input.style.cssText = 'padding:10px;border:var(--border-width) solid var(--border-color);border-radius:6px;background:var(--bg-primary);color:var(--text-main);outline:none;font-size:var(--fs-14);';
    
    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;margin-top:5px;';
    
    const btnCancel = document.createElement('button');
    btnCancel.textContent = t('common_cancel');
    btnCancel.style.cssText = 'padding:6px 12px;border:var(--border-width) solid var(--border-color);border-radius:4px;background:transparent;color:var(--text-muted);cursor:pointer;font-size:var(--fs-13);';
    
    const btnSubmit = document.createElement('button');
    btnSubmit.textContent = t('btn_unlock');
    btnSubmit.style.cssText = 'padding:6px 12px;border:none;border-radius:4px;background:var(--accent-color, #007acc);color:#fff;cursor:pointer;font-size:var(--fs-13);';
    
    btnRow.appendChild(btnCancel);
    btnRow.appendChild(btnSubmit);
    
    modal.appendChild(title);
    modal.appendChild(desc);
    modal.appendChild(input);
    modal.appendChild(btnRow);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    
    input.focus();
    
    const cleanup = () => document.body.removeChild(overlay);
    
    btnCancel.onclick = () => { cleanup(); resolve(null); };
    btnSubmit.onclick = () => { cleanup(); resolve(input.value); };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') { cleanup(); resolve(input.value); }
      if (e.key === 'Escape') { cleanup(); resolve(null); }
    };
  });
}

/**
 * After a dictionary is added with the AI switch ON: fold the How section and the Embedding model body above the
 * Collection so only their headings remain, and hide the Collection description. Only when the switch is ON.
 */
function foldSidebarForDictionaries() {
  if (document.body.classList.contains('sidebar-embed-off')) return;
  document.getElementById('sidebarHowSection')?.classList.add('collapsed');
  document.getElementById('sidebarModelBand')?.classList.add('collapsed');
  document.body.classList.add('sidebar-dict-added');
}

/** Loading a dictionary widens the right sidebar (policy: ui/layout/sidebarResizer.ts) */
function widenForDictionaryLoad() {
  void widenSidebarForDictionary();
}

export async function addKnowledgeSlot(customPath, importMode) {
  if (window.engineAPI && window.engineAPI.addKnowledgeSlot) {
    try {
      let res = await window.engineAPI.addKnowledgeSlot(customPath, undefined, importMode);
      if (res && res.requiresPassword) {
        const pwd = await promptForPassword(res.filePath);
        if (pwd) {
          res = await window.engineAPI.addKnowledgeSlot(res.filePath, pwd, res.importMode ?? importMode);
        } else {
          return null;
        }
      }
      if (res && res.success) {
        if (res.data) setKnowledgeItems(res.data);
        await updateSemanticStateDisplay();
        foldSidebarForDictionaries();
        widenForDictionaryLoad();
        // A file that was left out the moment it was added: say so now, with the reason
        const added = Array.isArray(res.slots) ? res.slots[res.slots.length - 1] : null;
        const addedNote = added && (added.compat?.state === 'excluded' || added.compat?.state === 'unreadable') ? slotCompatNote(added) : '';
        if (addedNote) showToast(`${added.name}: ${addedNote}`, 'warning');
        // The file type, shown on every add so the owner knows what kind of file it is
        if (res.copyFailure) showToast(t(res.copyFailure.errorCode, res.copyFailure.errorParams), 'warning');
        if (added) showToast(`${added.name}: ${t(added.textOnly ? 'slot_type_text_only' : 'slot_type_vector', { n: (added.itemCount ?? 0).toLocaleString() })}`, 'info');
        resetVectorSearchResults();
        refreshLinter();
        return res;
      } else if (res?.canceled) {
        // Returned so that a drop of several files stops asking
        return res;
      } else if (res && !res.success) {
        const errorMsg = res.errorCode ? t(res.errorCode, res.errorParams || {}) : (res.error || t('error_slot_add', { message: t('ep_unknown') }));
        alert(errorMsg);
      }
    } catch (err) {
      console.error("Failed to add knowledge slot:", err);
      alert(t('error_slot_add', { message: err.message }));
    }
  }
  return null;
}

export async function removeKnowledgeSlot(slotId) {
  if (window.engineAPI && window.engineAPI.removeKnowledgeSlot) {
    try {
      const res = await window.engineAPI.removeKnowledgeSlot(slotId);
      if (res && res.success) {
        if (res.data) setKnowledgeItems(res.data);
        await updateSemanticStateDisplay();
        resetVectorSearchResults();
        refreshLinter();
        return res;
      }
    } catch (err) {
      console.error("Failed to remove knowledge slot:", err);
    }
  }
  return null;
}

export async function changeGoalProfile() {
  if (window.engineAPI && window.engineAPI.setGoalProfile) {
    try {
      const res = await window.engineAPI.setGoalProfile();
      if (res && res.success) {
        await updateSemanticStateDisplay();
        refreshLinter();
        return res;
      }
    } catch (err) {
      console.error("Failed to change goal profile:", err);
    }
  }
  return null;
}

export async function resetGoalProfile() {
  if (window.engineAPI && window.engineAPI.resetGoalProfile) {
    try {
      await window.engineAPI.resetGoalProfile();
    } catch (e) {
      console.warn("resetGoalProfile failed:", e);
    }
  }
  await updateSemanticStateDisplay();
  refreshLinter();
}

export async function clearAllKnowledgeSlots() {
  if (window.engineAPI && window.engineAPI.clearAllKnowledgeSlots) {
    try {
      const res = await window.engineAPI.clearAllKnowledgeSlots();
      if (res && res.success) {
        setKnowledgeItems([]);
        await updateSemanticStateDisplay();
        resetVectorSearchResults();
        refreshLinter();
        return res;
      }
    } catch (err) {
      console.error("Failed to clear all knowledge slots:", err);
    }
  }
  return null;
}

export async function insertActiveTemplate(setEditorTextCallback) {
  if (window.engineAPI && window.engineAPI.getActiveProfile) {
    try {
      const prof = await window.engineAPI.getActiveProfile();
      if (prof?.template?.default_text) {
        if (typeof setEditorTextCallback === 'function') {
          setEditorTextCallback(prof.template.default_text);
        }
      }
    } catch (err) {
      console.error("Failed to insert active template:", err);
    }
  }
}

export async function importDictionary(customPaths) {
  if (window.engineAPI && window.engineAPI.importKnowledgeBase) {
    try {
      const res = await window.engineAPI.importKnowledgeBase(customPaths);
      if (res && res.success) {
        setKnowledgeItems(res.data);
        await updateSemanticStateDisplay();
        foldSidebarForDictionaries();
        widenForDictionaryLoad();
        resetVectorSearchResults();
        refreshLinter();
        return res;
      }
      // Encrypted files are refused with a reason; say it instead of doing nothing
      if (res?.encrypted && res.error) showToast(res.error, 'warning');
      else if (res && !res.canceled && res.error) showToast(res.errorCode ? t(res.errorCode, res.errorParams || {}) : t('error_slot_add', { message: res.error }), 'warning');
    } catch (err) {
      console.error("Failed to import dictionary:", err);
    }
  }
  return null;
}

export async function initQuickDictionary() {
  try {
    await updateSemanticStateDisplay();

    if (window.engineAPI && window.engineAPI.getKnowledgeBase) {
      const kbItems = await window.engineAPI.getKnowledgeBase();
      if (Array.isArray(kbItems) && kbItems.length > 0) {
        setKnowledgeItems(kbItems);
        return;
      }
    }
    
    if (window.engineAPI && window.engineAPI.loadImeDict) {
      const rawText = await window.engineAPI.loadImeDict();
      if (rawText) {
        allDictEntries.length = 0;
        const lines = rawText.split('\n');
        for (const line of lines) {
          const parts = line.split('\t');
          if (parts.length >= 2) {
            const subtitle = parts[0].trim();
            const title = parts[1] ? parts[1].trim() : subtitle;
            const note = parts[3] || '';
            const entry = {
              item: { id: title, title: title, subtitle: subtitle, code: 'UNKNOWN' },
              note: note,
              isQuick: true
            };
            allDictEntries.push(entry);
          }
        }
      }
    }
  } catch (err) {
    console.error("Failed to load quick dictionary:", err);
  }
}

/** True while the Knowledge holds at least one dictionary entry. */
export function hasKnowledgeDictionary() {
  return allKnowledgeItems.length > 0 || allDictEntries.length > 0;
}

export function getQuickMatches(query, limit = 5) {
  if (!allKnowledgeItems || allKnowledgeItems.length === 0) {
    if (allDictEntries && allDictEntries.length > 0) {
      return allDictEntries.slice(0, limit).map(e => ({
        id: e.item.id,
        name: e.item.title,
        score: 0.95,
        ...e.item
      }));
    }
    return [];
  }

  const q = (query || '').trim().toLowerCase();
  if (!q) {
    return allKnowledgeItems.slice(0, limit).map(item => ({ ...item, score: 1.0 }));
  }

  const matches = [];

  for (const item of allKnowledgeItems) {
    let combinedText = '';
    for (const v of Object.values(item)) {
      if (typeof v === 'string' || typeof v === 'number') {
        combinedText += ` ${v}`;
      } else if (typeof v === 'object' && v !== null) {
        for (const subV of Object.values(v)) {
          if (typeof subV === 'string' || typeof subV === 'number') {
            combinedText += ` ${subV}`;
          }
        }
      }
    }
    combinedText = combinedText.toLowerCase();

    if (combinedText.includes(q)) {
      let score = 0.90;
      const title = (item.name || item.title || item.label || '').toLowerCase();
      const code = (item.id || item.code || '').toLowerCase();
      if (title && title === q) {
        score = 1.0;
      } else if (title && title.startsWith(q)) {
        score = 0.98;
      } else if (code && code.startsWith(q)) {
        score = 0.95;
      }
      matches.push({ ...item, score });
    }
  }

  matches.sort((a, b) => b.score - a.score);

  if (matches.length > 0) {
    return matches.slice(0, limit);
  }

  return [];
}

// The selected embedding model changed what can be compared: draw the dictionary list again
if (typeof window !== 'undefined') {
  window.addEventListener('app:slotCompatChanged', () => { updateSemanticStateDisplay(); });
  // The hints of the empty Guidelines and Knowledge cards are built in code (t()), so they are drawn again in the new language
  window.addEventListener('app:languageChanged', () => { updateSemanticStateDisplay(); });
}
