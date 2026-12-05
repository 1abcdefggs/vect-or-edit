import { tabs, activeTabId, switchTab, closeTab, createBlankTab, duplicateTab, setTabFormat, getTabFormat } from './tabState.js';
import { holdersOf, confirmTakePath, releasePath } from '../io/openDocuments.js';
import { holdWritesOf } from '../io/writeQueue.js';
import { withFormatExtension } from '../../../shared/documentFormat';
import { formatOfName } from '../../../shared/documentFormat';
import { showConfirmModal } from '../../ui/notifications/confirmModal.js';
import { editorEvents } from '../core/editorEvents.js';
import { writeDraft } from '../io/draftStore.js';
import { t } from '../../core/i18n.js';
import { formatTipText } from '../../core/tipFormat';
import { icons } from '../../core/icons.js';

/** The close mark of a tab (shared by the tab row and its sample in the settings page) */
const CLOSE_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';

/**
 * Fills each [data-tab-sample] (settings page, "Using the tabs") with a still picture of one tab and + New.
 * It uses the classes and icons of the real tab row, so the picture follows the theme and any change to the row.
 * The labels carry data-i18n, so loadLocales translates them. The picture is not interactive.
 */
export function renderTabSample(root = document) {
  root.querySelectorAll('[data-tab-sample]').forEach((el) => {
    el.innerHTML = `<div class="editor-tab-item active is-saved">`
      + `<span class="btn-tab-close">${CLOSE_ICON}</span>`
      + `<span class="tab-title" data-i18n="tab_sample_name">Doc-1.md</span>`
      + `<span class="btn-tab-duplicate">${icons.duplicate}</span>`
      + `</div>`
      + `<span class="btn-tab-new">${icons.plus}<span class="btn-tab-new-label" data-i18n="tab_label_new">New</span></span>`;
  });
}

export function triggerRpgSavedExpFloat(tabId = activeTabId) {
  const tabsContainer = document.getElementById('editorTabsList');
  if (!tabsContainer) return;

  const targetTab = tabId ? tabsContainer.querySelector(`[data-tab-id="${tabId}"]`) : tabsContainer.querySelector('.editor-tab-item.active');
  if (!targetTab) return;

  const existing = targetTab.querySelector('.rpg-saved-float');
  if (existing) existing.remove();

  const floatBadge = document.createElement('span');
  floatBadge.className = 'rpg-saved-float';
  floatBadge.textContent = t('badge_saved_float');
  targetTab.appendChild(floatBadge);

  setTimeout(() => {
    floatBadge.remove();
  }, 950);
}

function updateSaveAllButtonState() {
  const btnSaveAll = document.getElementById('btnSaveAll');
  if (!btnSaveAll) return;
  // The hover text explains the rule: the tooltip key follows the enabled state
  const enabled = tabs.length >= 2;
  const tipKey = enabled ? 'btn_save_all_title' : 'tip_save_all_needs_tabs';
  btnSaveAll.classList.toggle('disabled', !enabled);
  btnSaveAll.setAttribute('data-i18n-title', tipKey);
  btnSaveAll.title = formatTipText(tipKey, t(tipKey));
}

// The right-click menu of a tab. It closes on a press outside it or on Escape.
let tabMenuEl = null;

function closeTabMenu() {
  tabMenuEl?.remove();
  tabMenuEl = null;
  document.removeEventListener('mousedown', onOutsidePress);
  document.removeEventListener('keydown', onMenuKey);
}

function onOutsidePress(e) {
  if (!tabMenuEl?.contains(e.target)) closeTabMenu();
}

function onMenuKey(e) {
  if (e.key === 'Escape') closeTabMenu();
}

function showTabMenu(x, y, tabId) {
  closeTabMenu();
  const menu = document.createElement('div');
  menu.className = 'tab-context-menu';
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  const duplicate = document.createElement('button');
  duplicate.type = 'button';
  duplicate.className = 'tab-context-menu-item';
  duplicate.textContent = t('menu_tab_duplicate');
  duplicate.addEventListener('click', () => {
    closeTabMenu();
    duplicateTab(tabId);
  });
  menu.append(duplicate);
  document.body.append(menu);
  tabMenuEl = menu;
  document.addEventListener('mousedown', onOutsidePress);
  document.addEventListener('keydown', onMenuKey);
}

export function renderTabs() {
  const tabsContainer = document.getElementById('editorTabsList');
  if (!tabsContainer) return;
  tabsContainer.innerHTML = '';

  tabs.forEach(tab => {
    const tabEl = document.createElement('div');
    tabEl.setAttribute('data-tab-id', tab.id);
    tabEl.className = `editor-tab-item ${tab.id === activeTabId ? 'active' : ''} ${tab.isDirty ? 'is-dirty' : 'is-saved'}`;
    tabEl.title = t('tip_tab_rename', { name: tab.filePath || tab.title });

    // Left-aligned close button (larger, distinct) + status badge + title.
    // Built with DOM calls so a file name is never parsed as HTML.
    const closeBtn = document.createElement('button');
    closeBtn.className = 'btn-tab-close';
    closeBtn.title = t('tip_menu_close_tab');
    closeBtn.innerHTML = CLOSE_ICON;
    tabEl.append(closeBtn);

    if (tab.isDirty) {
      const dirtyDot = document.createElement('span');
      dirtyDot.className = 'tab-dirty-dot';
      dirtyDot.title = t('close_tab_unsaved_title');
      tabEl.append(dirtyDot);
    }

    const titleEl = document.createElement('span');
    titleEl.className = 'tab-title';
    titleEl.textContent = tab.title;
    tabEl.append(titleEl);

    // Duplicate sits on the right of its own tab, so it is clear which tab is copied.
    // Its click must not reach the tab (which would switch to it).
    const duplicateBtn = document.createElement('button');
    duplicateBtn.type = 'button';
    duplicateBtn.className = 'btn-tab-duplicate';
    duplicateBtn.title = t('tip_tab_duplicate');
    // The label hides when the tab bar is narrow (buttons.css @container rule); the title keeps the full name
    duplicateBtn.innerHTML = icons.duplicate;
    duplicateBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      duplicateTab(tab.id);
    });
    tabEl.append(duplicateBtn);

    // Re-selecting the active tab would rebuild every tab element and refocus Monaco, which
    // detaches the element before a double-click (rename) lands on it.
    tabEl.addEventListener('click', () => {
      if (tab.id !== activeTabId) switchTab(tab.id);
    });
    tabEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showTabMenu(e.clientX, e.clientY, tab.id);
    });

    const titleSpan = tabEl.querySelector('.tab-title');
    if (titleSpan) {
      tabEl.addEventListener('dblclick', (e) => {
        // Prevent triggering if clicked on close button
        if (e.target.closest('.btn-tab-close, .btn-tab-duplicate')) return;
        e.stopPropagation();

        const input = document.createElement('input');
        input.type = 'text';
        input.value = tab.title;
        input.className = 'tab-rename-input';
        // Prominent, high-contrast overlay input that fits the tab and ensures text is fully visible
        input.style.cssText = `
          background: var(--bg-primary, #0f172a);
          color: #ffffff;
          border: 1.5px solid var(--accent-color, #38bdf8);
          border-radius: 3px;
          font-size: var(--fs-12);
          font-weight: 600;
          font-family: inherit;
          padding: 2px 6px;
          min-width: 110px;
          max-width: 180px;
          outline: none;
          box-shadow: 0 0 8px rgba(56, 189, 248, 0.5);
          z-index: 10;
        `;

        let isHandled = false;
        const saveNewName = async () => {
          if (isHandled) return;
          isHandled = true;
          const newName = input.value.trim();
          // A typed extension sets the format; a change of format asks first, as Windows does when an extension changes
          const nextFormat = /\.(md|markdown|txt)$/i.test(newName) ? formatOfName(newName) : null;
          const formatChanges = nextFormat !== null && nextFormat !== getTabFormat(tab);
          let confirmed = !formatChanges || await showConfirmModal({
            title: t('rename_format_title'),
            message: t('rename_format_confirm'),
            type: 'warning',
            confirmText: t('ep_change')
          });
          // The new extension moves a saved tab to another path, which another tab may hold
          if (confirmed && formatChanges && tab.filePath) {
            const target = withFormatExtension(tab.filePath, nextFormat);
            const holders = holdersOf(tabs, target, tab);
            if (holders.length > 0) {
              confirmed = await confirmTakePath(target);
              if (confirmed) {
                // A save of theirs under way ends first, so it cannot take the path back
                const release = await holdWritesOf(holders);
                try {
                  await releasePath(holders);
                } finally {
                  release();
                }
              }
            }
          }
          if (newName && newName !== tab.title && confirmed) {
            tab.title = newName;
            tab.isDirty = true;
            if (formatChanges) setTabFormat(tab, nextFormat, { notify: false });
            editorEvents.emit('onStatusBarUpdateNeeded', tab.title);

            // Auto-persist new name to local autosave cache
            writeDraft(tab);
          }
          renderTabs();
        };

        input.addEventListener('keydown', (ke) => {
          if (ke.key === 'Enter') {
            saveNewName();
          } else if (ke.key === 'Escape') {
            isHandled = true;
            renderTabs();
          }
        });
        input.addEventListener('blur', saveNewName);

        titleSpan.replaceWith(input);
        input.focus();
        input.select();
      });
    }

    const btnClose = tabEl.querySelector('.btn-tab-close');
    if (btnClose) {
      btnClose.addEventListener('click', (ev) => closeTab(tab.id, ev));
    }

    tabsContainer.appendChild(tabEl);
  });

  // New tab button after the tabs: the same box as the tab's own buttons, with its label so it is clear what it does
  const btnInlineNewTab = document.createElement('button');
  btnInlineNewTab.type = 'button';
  btnInlineNewTab.className = 'btn-tab-new';
  btnInlineNewTab.id = 'btnNewTabInline';
  btnInlineNewTab.title = t('tip_tab_new');
  btnInlineNewTab.innerHTML = `${icons.plus}<span class="btn-tab-new-label">${t('tab_label_new')}</span>`;
  btnInlineNewTab.addEventListener('click', () => createBlankTab());
  tabsContainer.appendChild(btnInlineNewTab);

  updateSaveAllButtonState();
  updateCloseAllMenuItem();
}

// "Close All Tabs" is shown only when there are two or more tabs; with one tab it would equal "Close Tab"
function updateCloseAllMenuItem() {
  const item = document.getElementById('menuItemCloseAllTabs');
  if (item) item.hidden = tabs.length < 2;
}

// Bind event bus listeners
editorEvents.on('onTabRenderNeeded', renderTabs);
editorEvents.on('triggerRpgSavedExpFloat', triggerRpgSavedExpFloat);
// Tab labels, tooltips and the new-tab button are built with t(), so they are rebuilt in the new language
if (typeof window !== 'undefined') {
  window.addEventListener('app:languageChanged', () => renderTabs());
}
