import { icons } from '../../core/icons.js';
import { STORAGE_KEYS } from '../../core/constants.js';
import { readStorage, writeStorage } from '../../core/storage.js';
import { t } from '../../core/i18n.js';
import { insertTextIntoEditor } from '../core/editorCore.js';
import { triggerSearchAndRender, peekSelection, selectionWithContext } from '../../search/vectorSearch.js';
import { escapeHtml } from '../../core/escape.js';
import { hasKnowledgeDictionary } from '../../search/dictionary.js';
import { dictionaryDisplayName } from '../../search/dictionaryNames.js';
import { knowledgeSearchBlocker, llmChatBlocker } from '../../core/aiAccess.js';
import { isGoogleSearchEnabled, openGoogleSearch, openLlmChat } from '../../core/externalActions.js';
import { openAddInfoForm } from './addInfoForm.js';
import { disablePasteWithoutText } from '../../ui/components/pasteState.js';
import { selectSearchedRange, selectInsertRange } from '../../search/searchTarget.js';
import { selectSidebarTab } from '../../ui/ai/chatPlacement.js';

export function createMenuButton({ className, title, innerHTML, onClick }) {
  const btn = document.createElement('button');
  if (className) btn.className = className;
  if (title) btn.title = title;
  if (innerHTML) btn.innerHTML = innerHTML;
  if (onClick) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(e);
    });
  }
  return btn;
}

// Chat icon and label of the "LLM Chat & Rewrite" entry of the selection pill
// Why the AI chat cannot be used: a second line in the selection pill
const LLM_REASON_KEYS = {
  llm_off: 'ai_chat_reason_off',
  no_provider: 'ai_chat_reason_no_provider'
};
// The tooltip of "Set up AI chat" in the right-click menu. WHY its own texts: they say that a click opens the settings
const LLM_SETUP_TIP_KEYS = {
  llm_off: 'ctx_chat_setup_tip_off',
  no_provider: 'ctx_chat_setup_tip_no_provider'
};

function llmChatInnerHtml(blocker, withReason = true) {
  const reason = blocker && withReason
    ? `<span style="display: block; font-size: var(--fs-11); color: var(--overlay-muted); white-space: normal;">${t(LLM_REASON_KEYS[blocker])}</span>`
    : '';
  return `<span class="material-symbols-outlined" style="font-size: var(--menu-icon-glyph, var(--icon-text-size)); color: var(--overlay-accent, #1d4ed8);">chat</span> <span style="display: flex; flex-direction: column; align-items: flex-start;"><span>${t('ctx_llm_chat_rewrite')}</span>${reason}</span>`;
}

// Reasons in text: "Search Knowledge" needs a dictionary; the vector entry also needs the Embedding switch and model
const BLOCKER_REASON_KEYS = {
  embed_off: 'ai_suggest_reason_embed_off',
  no_model: 'ai_suggest_reason_no_model',
  no_dictionary: 'ai_suggest_reason_no_dictionary'
};

/** The reason line shown under a disabled "Search Knowledge" entry, or '' when it can run. */
function blockerReasonHtml(blocker) {
  if (!blocker) return '';
  return `<span style="display: block; font-size: var(--fs-11); color: var(--overlay-muted); white-space: normal;">${t(BLOCKER_REASON_KEYS[blocker])}</span>`;
}

// WHY 5: the chips are a shortcut; the sidebar holds the whole answer
const CHIP_COUNT = 5;

/** The chips of an answer's words (selection pill), or null when it has none. Dictionary text is escaped */
function candidateChips(answer, className, onDismiss, target) {
  const words = (answer?.words || []).slice(0, CHIP_COUNT);
  if (words.length === 0) return null;
  const list = document.createElement('div');
  list.className = className;
  words.forEach((word) => {
    const { name, definition } = word;
    // WHY not cut here: CSS shortens it to the menu's width, and the tooltip gives all of it
    const desc = definition || '';
    list.appendChild(createMenuButton({
      className: 'pill-candidate-chip',
      title: t('tip_insert_candidate', { label: `${name} ${desc ? `(${desc})` : ''}`.trim() }),
      innerHTML: `<span class="chip-title">${escapeHtml(name)}</span>${desc ? `<span class="chip-desc">${escapeHtml(desc)}</span>` : ''}`,
      onClick: () => {
        onDismiss();
        selectSearchedRange(target);
        insertTextIntoEditor(selectInsertRange(name, word));
      }
    }));
  });
  return list;
}

// The same wording as the headings of the result list in the sidebar
const CANDIDATE_HEADING_KEYS = { named: 'results_words_in_selection', partial: 'results_words_containing' };

/**
 * The candidates of the right-click menu, or null when there are none. Each word once, its meanings under it.
 * WHY no buttons: the menu only shows them; the sidebar's Insert button is what changes the text
 */
function candidateRows(answer) {
  const words = (answer?.words || []).slice(0, CHIP_COUNT);
  if (words.length === 0) return null;
  const list = document.createElement('div');
  list.className = 'pill-quick-candidates pill-quick-candidates--top';
  // WHY: a click anywhere closes the menu, and reading a row must not
  list.addEventListener('click', (e) => e.stopPropagation());
  const groups = new Map();
  words.forEach(({ name, definition, partOfSpeech }) => {
    let group = groups.get(name);
    if (!group) {
      group = document.createElement('div');
      group.className = 'candidate-group';
      const word = document.createElement('div');
      word.className = 'chip-title';
      word.textContent = name;
      group.appendChild(word);
      list.appendChild(group);
      groups.set(name, group);
    }
    if (!partOfSpeech && !definition) return;
    const row = document.createElement('div');
    row.className = 'candidate-meaning';
    // WHY the tooltip: CSS cuts the row at two lines
    row.title = definition || '';
    row.innerHTML = `${partOfSpeech ? `<span class="candidate-pos">${escapeHtml(partOfSpeech)}</span> ` : ''}${escapeHtml(definition || '')}`;
    group.appendChild(row);
  });
  return list;
}

/**
 * The button that moves the candidates between "above the entries" and "beside them". onSwitch places the menu again.
 * WHY in the candidates' heading (owner): the candidates are what moves, so the control belongs on them
 */
function candidatesLayoutButton(menu, onSwitch) {
  const button = createMenuButton({
    className: 'custom-context-menu-item custom-context-menu-item-quiet candidates-layout-button',
    onClick: () => {
      menu.candidatesLayout = menu.candidatesLayout === 'right' ? 'above' : 'right';
      try {
        writeStorage(STORAGE_KEYS.CONTEXT_CANDIDATES_LAYOUT, menu.candidatesLayout);
      } catch { /* WHY ignored: the open menu still switches; only the next opening keeps the old layout */ }
      describe();
      onSwitch?.();
    }
  });
  // WHY by the next click: the arrow shows where the column moves and the name says it, not what is shown
  const describe = () => {
    const toRight = menu.candidatesLayout !== 'right';
    const label = t(toRight ? 'ctx_candidates_show_right' : 'ctx_candidates_show_above');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.innerHTML = toRight ? icons.arrowRight : icons.arrowUp;
  };
  describe();
  return button;
}

/** The first row of the right-click menu's candidate list: what the words are and where from, and the layout button */
function addCandidatesHeading(list, answer, layoutButton) {
  const names = answer.words.slice(0, CHIP_COUNT).map(({ slotId }) => dictionaryDisplayName(slotId)).filter(Boolean);
  const heading = document.createElement('div');
  heading.className = 'candidates-heading';
  heading.setAttribute('id', 'ctxCandidatesHeading');
  const kind = CANDIDATE_HEADING_KEYS[answer.words[0]?.kind] || 'results_meanings';
  heading.textContent = [t(kind), ...new Set(names)].join(t('breakdown_separator'));
  // WHY: one line, so a long name is cut; the tooltip has all of it
  heading.title = heading.textContent;
  list.setAttribute('role', 'group');
  // WHY the text element, not the row: the group's name must not take in the button's name
  list.setAttribute('aria-labelledby', 'ctxCandidatesHeading');
  const row = document.createElement('div');
  row.className = 'candidates-heading-row';
  row.appendChild(heading);
  row.appendChild(layoutButton);
  list.prepend(row);
}

export function buildPillMenu({ selectedText, onSelectCallback, onDismiss, onChips }) {
  const menu = document.createElement('div');
  menu.className = 'custom-context-menu compact-suggest-pill';

  const topRow = document.createElement('div');
  topRow.className = 'pill-top-row';
  topRow.style.flexDirection = 'column';
  topRow.style.alignItems = 'stretch';

  const blocker = knowledgeSearchBlocker(hasKnowledgeDictionary());
  const modelReady = blocker === null;

  const btnSuggest = createMenuButton({
    className: 'pill-action-btn primary',
    title: modelReady ? t('suggest_context_menu') : t('ai_suggest_model_unset_title'),
    // Disabled items are greyed, so the reason is a second line in normal text colour, not part of the grey label
    innerHTML: `${icons.search} <span>${t('ctx_ai_suggest_label')}</span>${blockerReasonHtml(blocker)}`,
    onClick: () => {
      if (!modelReady) return;
      onDismiss();
      triggerSearchAndRender(selectedText);
      if (onSelectCallback) onSelectCallback('suggest');
    }
  });
  if (!modelReady) {
    btnSuggest.disabled = true;
    btnSuggest.classList.add('disabled');
  }
  topRow.appendChild(btnSuggest);

  const llmBlocker = llmChatBlocker();
  const btnLlmChat = createMenuButton({
    className: 'pill-action-btn secondary',
    title: t('tip_ctx_llm_chat_rewrite'),
    innerHTML: llmChatInnerHtml(llmBlocker),
    onClick: () => {
      onDismiss();
      openLlmChat(selectedText);
    }
  });
  if (llmBlocker) btnLlmChat.disabled = true;
  topRow.appendChild(btnLlmChat);

  // Add the user's own information about the selected text to Knowledge (needs the embedding model, not a loaded dictionary)
  const addInfoBlocker = knowledgeSearchBlocker(true);
  const btnAddInfo = createMenuButton({
    className: 'pill-action-btn secondary',
    title: addInfoBlocker === null ? t('tip_ctx_add_info') : t(BLOCKER_REASON_KEYS[addInfoBlocker]),
    innerHTML: `${icons.plus} <span>${t('ctx_add_info_label')}</span>${blockerReasonHtml(addInfoBlocker)}`,
    onClick: (e) => {
      if (addInfoBlocker !== null) return;
      const rect = e.currentTarget.closest('.custom-context-menu')?.getBoundingClientRect();
      onDismiss();
      openAddInfoForm({ selectedText, left: rect ? rect.left : 100, top: rect ? rect.top : 100 });
    }
  });
  if (addInfoBlocker !== null) btnAddInfo.disabled = true;
  topRow.appendChild(btnAddInfo);

  if (isGoogleSearchEnabled()) {
    const btnQuickGoogle = createMenuButton({
      className: 'pill-action-btn secondary',
      title: t('action_google_search'),
      innerHTML: `${icons.google} <span>${t('action_google_search')}</span> <span class="external-action-icon">↗</span>`,
      onClick: () => {
        onDismiss();
        openGoogleSearch(selectedText);
      }
    });
    topRow.appendChild(btnQuickGoogle);
  }
  menu.appendChild(topRow);

  // The menu opens at once; the chips come when the answer is there
  const { target } = selectionWithContext(selectedText);
  void triggerSearchAndRender(selectedText).then((answer) => {
    if (!menu.isConnected) return;
    const chips = candidateChips(answer, 'pill-quick-candidates', onDismiss, target);
    if (!chips) return;
    menu.appendChild(chips);
    onChips?.();
  });
  return { menu };
}

const symbol = (name) => `<span class="material-symbols-outlined" style="font-size: var(--menu-icon-glyph, var(--icon-text-size));">${name}</span>`;

function appendSeparator(menu) {
  const separator = document.createElement('div');
  separator.className = 'custom-context-menu-separator';
  menu.appendChild(separator);
}

/** Entries that share one line (Copy | Cut | Paste, Undo | Redo, ...). */
function appendRow(menu, buttons) {
  const row = document.createElement('div');
  row.className = 'custom-context-menu-row';
  buttons.forEach((btn) => row.appendChild(btn));
  menu.appendChild(row);
}

/** Opens the right panel when it is closed and shows its results tab */
function showResultsPanel() {
  const sidebar = document.getElementById('suggestionSidebar');
  // WHY the rail button, not app:editorWidth: that one also resets the panel's width
  if (sidebar?.classList.contains('collapsed')) document.getElementById('btnRailExpand')?.click();
  // WHY: with the AI chat as a tab, the results are on the other one
  selectSidebarTab('collection');
}

/**
 * Cuts the selection. The text is removed only once the clipboard holds it.
 * WHY read from the document: the spaces at the edges go to the clipboard as they are removed
 */
async function cutSelection() {
  const editor = window.monacoEditorInstance;
  const model = editor?.getModel?.();
  const range = editor?.getSelection?.();
  if (!model || !range) return;
  const version = model.getVersionId();
  try {
    await navigator.clipboard.writeText(model.getValueInRange(range));
  } catch (err) {
    console.warn('[contextMenu] cut: the clipboard could not be written:', err);
    return;
  }
  // WHY: the document may have changed while the clipboard was written
  if (editor.getModel() !== model || model.getVersionId() !== version) return;
  editor.setSelection(range);
  insertTextIntoEditor('');
}

/**
 * Right-click menu of the editor. One component for both cases; the selection only decides what is shown.
 * Order (owner 20261224): Cut | Copy | Paste and Select All first, then the search entries (selection only),
 * then Undo | Redo and the right panel | Settings.
 */
export function buildPatternAMenu({ selectedText, onDismiss, onChips }) {
  const menu = document.createElement('div');
  menu.className = 'custom-context-menu context-menu-full pattern-a-vertical';
  // Read by the placement (contextMenuManager.js), which knows whether there is room beside the menu
  // WHY right unless "above" was chosen: beside the entries, the entries do not move when the candidates arrive
  menu.candidatesLayout = readStorage(STORAGE_KEYS.CONTEXT_CANDIDATES_LAYOUT) === 'above' ? 'above' : 'right';

  const hasText = !!(selectedText && selectedText.trim());
  const model = window.monacoEditorInstance?.getModel?.();

  // One entry: dismisses the menu, then runs its action. An inactive entry says why in its tooltip.
  const entry = ({ label, icon, action, disabledReason, primary = false }) => {
    const btn = createMenuButton({
      className: primary ? 'custom-context-menu-item custom-context-menu-item-primary' : 'custom-context-menu-item',
      title: disabledReason || '',
      innerHTML: `${icon} <span>${label}</span>`,
      onClick: () => {
        onDismiss();
        action();
      }
    });
    if (disabledReason) btn.disabled = true;
    return btn;
  };
  const runEditorCommand = (command) => () => {
    const editor = window.monacoEditorInstance;
    if (!editor) return;
    editor.focus();
    editor.trigger('contextmenu', command, null);
  };
  const runEditorAction = (actionId) => () => {
    const editor = window.monacoEditorInstance;
    if (!editor) return;
    editor.focus();
    editor.getAction(actionId)?.run();
  };

  const copyEntry = hasText
    ? entry({ label: t('menu_edit_copy'), icon: icons.copy, action: () => navigator.clipboard.writeText(selectedText) })
    : entry({ label: t('ctx_copy_all'), icon: icons.copy, action: () => {
      const allText = window.monacoEditorInstance?.getValue() || '';
      if (allText) navigator.clipboard.writeText(allText);
    } });
  const cutEntry = entry({ label: t('menu_edit_cut'), icon: icons.cut, action: cutSelection });
  const pasteEntry = entry({ label: t('menu_edit_paste'), icon: icons.paste, action: async () => { const text = await navigator.clipboard.readText(); if (text) insertTextIntoEditor(text); } });
  disablePasteWithoutText(pasteEntry);
  const selectAllEntry = entry({ label: t('menu_edit_select_all'), icon: symbol('select_all'), action: runEditorAction('editor.action.selectAll') });

  // 0. Dictionary candidates for the selection, first in the menu when the answer is there. The search fills only the
  // candidates: the sidebar changes when the user picks Knowledge
  if (hasText && hasKnowledgeDictionary()) {
    const selection = selectionWithContext(selectedText);
    void peekSelection(selection).then((answer) => {
      if (!menu.isConnected) return;
      const chips = candidateRows(answer);
      if (!chips) return;
      addCandidatesHeading(chips, answer, candidatesLayoutButton(menu, onChips));
      const separator = document.createElement('div');
      separator.className = 'custom-context-menu-separator';
      menu.prepend(chips, separator);
      onChips?.();
    });
  }

  // 1. Cut | Copy | Paste, then Select All, with a selection; Copy All | Paste | Select All without one
  appendRow(menu, hasText ? [cutEntry, copyEntry, pasteEntry] : [copyEntry, pasteEntry, selectAllEntry]);
  if (hasText) menu.appendChild(selectAllEntry);
  appendSeparator(menu);

  // 2. Search entries, only with a selection
  if (hasText) {
    // Knowledge | AI Chat on one line (owner 20261224)
    const llmBlocker = llmChatBlocker();
    const chatIcon = (color) => `<span class="material-symbols-outlined" style="font-size: var(--menu-icon-glyph, var(--icon-text-size));${color}">chat</span>`;
    // WHY not inactive while the chat cannot be used: the entry is the way to set it up. It opens the settings only,
    // at the card the chat's own gear opens; it never switches the chat on and sends nothing
    const btnLlm = createMenuButton(llmBlocker ? {
      // WHY not the quiet look: it is usable and must not read as inactive
      className: 'custom-context-menu-item',
      title: t(LLM_SETUP_TIP_KEYS[llmBlocker]),
      innerHTML: `${chatIcon('')} <span>${t('ctx_chat_setup')}</span>`,
      onClick: () => {
        onDismiss();
        window.dispatchEvent(new CustomEvent('app:openSettings', { detail: { tab: 'tabEditor', card: 'grp_llm_assistant' } }));
      }
    } : {
      className: 'custom-context-menu-item',
      title: t('ctx_llm_chat_rewrite'),
      innerHTML: `${chatIcon(' color: var(--overlay-accent, #1d4ed8);')} <span>${t('ctx_chat_short')}</span>`,
      onClick: () => {
        onDismiss();
        openLlmChat(selectedText);
      }
    });
    // The entries are short on purpose: the full name is the tooltip, and an inactive one says why there

    // WHY the text search rule: the results show with or without the Embedding switch and model
    const blocker = knowledgeSearchBlocker(hasKnowledgeDictionary());
    const btnKnowledge = createMenuButton({
      className: 'custom-context-menu-item custom-context-menu-item-primary',
      title: t('suggest_context_menu'),
      innerHTML: `${icons.search} <span>${t('ctx_knowledge_short')}</span>`,
      onClick: () => {
        onDismiss();
        showResultsPanel();
        triggerSearchAndRender(selectedText);
      }
    });
    if (blocker) {
      btnKnowledge.disabled = true;
      btnKnowledge.title = t(BLOCKER_REASON_KEYS[blocker]);
    }
    appendRow(menu, [btnKnowledge, btnLlm]);

    // Google | Add info on one line
    const webRow = [];
    // Offered only while Google search is on in the settings; the arrow tells that it opens the web browser
    if (isGoogleSearchEnabled()) {
      const googleEntry = entry({
        label: t('action_google_search'),
        icon: icons.google,
        action: () => openGoogleSearch(selectedText)
      });
      googleEntry.title = t('tip_external_link');
      const where = 'beforeend';
      const arrow = `<span class="external-action-icon" aria-hidden="true">${icons.externalLink}</span>`;
      googleEntry.insertAdjacentHTML(where, arrow);
      webRow.push(googleEntry);
    }
    // Add the user's own information about the selection to Knowledge (needs the embedding model, not a dictionary)
    const addInfoBlocker = knowledgeSearchBlocker(true);
    const addInfoEntry = createMenuButton({
      className: 'custom-context-menu-item',
      title: addInfoBlocker === null ? t('tip_ctx_add_info') : t(BLOCKER_REASON_KEYS[addInfoBlocker]),
      innerHTML: `${icons.plus} <span>${t('ctx_add_info_label')}</span>`,
      onClick: (e) => {
        const rect = e.currentTarget.closest('.custom-context-menu')?.getBoundingClientRect();
        onDismiss();
        openAddInfoForm({ selectedText, left: rect ? rect.left : 100, top: rect ? rect.top : 100 });
      }
    });
    if (addInfoBlocker !== null) addInfoEntry.disabled = true;
    webRow.push(addInfoEntry);
    appendRow(menu, webRow);
    appendSeparator(menu);
  }

  // 3. Undo | Redo, inactive while there is nothing to undo or redo
  appendRow(menu, [
    entry({
      label: t('menu_edit_undo'),
      icon: symbol('undo'),
      action: runEditorCommand('undo'),
      disabledReason: model?.canUndo?.() === false ? t('ctx_undo_empty') : ''
    }),
    entry({
      label: t('menu_edit_redo'),
      icon: symbol('redo'),
      action: runEditorCommand('redo'),
      disabledReason: model?.canRedo?.() === false ? t('ctx_redo_empty') : ''
    })
  ]);

  // 4. Right panel | Settings. Hide folds the panel to its compact rail; Show opens it at the default width
  const sidebar = document.getElementById('suggestionSidebar');
  const panelFolded = !!sidebar?.classList.contains('collapsed');
  // One toggle: it names the action that applies now (Hide while the panel is open, Show while it is folded)
  const panelToggle = entry({
    label: panelFolded ? t('ctx_right_panel_show') : t('ctx_right_panel_hide'),
    icon: symbol(panelFolded ? 'chevron_left' : 'chevron_right'),
    action: () => window.dispatchEvent(new CustomEvent('app:editorWidth', {
      detail: { mode: panelFolded ? 'default' : 'maximize' }
    }))
  });

  // Settings: the gear alone at the right; its name is the tooltip and the accessible name
  const settingsLabel = t('ctx_open_settings');
  const settingsBtn = createMenuButton({
    className: 'custom-context-menu-item custom-context-menu-icon-only',
    title: settingsLabel,
    innerHTML: icons.settings,
    onClick: () => {
      onDismiss();
      window.dispatchEvent(new CustomEvent('app:openSettings', { detail: { tab: 'tabEditor' } }));
    }
  });
  settingsBtn.setAttribute('aria-label', settingsLabel);
  appendRow(menu, [panelToggle, settingsBtn]);

  return menu;
}
