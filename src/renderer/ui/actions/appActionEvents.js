import { setEditorContent, focusEditor } from '../../editor/editorManager.js';
import { changeGoalProfile, resetGoalProfile, insertActiveTemplate, addKnowledgeSlot, clearAllKnowledgeSlots, importDictionary } from '../../search/dictionary.js';
import { enableFileDrop } from './fileDrop.js';
import { setLedStatus, led } from '../../core/statusManager.js';
import { showToast } from '../notifications/toastManager.js';
import { showConfirmModal } from '../notifications/confirmModal.js';
import { t } from '../../core/i18n.js';
import { commandManager } from '../../core/commandManager';
import { icons } from '../../core/icons.js';
import { readStorage } from '../../core/storage.js';
import { STORAGE_KEYS } from '../../core/constants.js';
import { SIDEBAR_PANE } from '../layout/paneLimits.js';
import { saveLayoutSize } from '../layout/layoutMemory.js';

export function bindAppActionEvents() {
  // Icon slots marked data-svg-icon get their SVG from core/icons.ts (one source for every copy of the icon)
  document.querySelectorAll('[data-svg-icon]').forEach((el) => {
    const name = el.getAttribute('data-svg-icon');
    if (name && icons[name]) el.innerHTML = icons[name];
  });
  const btnSave = document.getElementById('btnSave');
  const btnResetGoal = document.getElementById('btnResetGoal');
  const btnInsertTemplate = document.getElementById('btnInsertTemplate');
  const btnAddSlot = document.getElementById('btnAddSlot');
  const btnClearAllSlots = document.getElementById('btnClearAllSlots');
  const btnImportPreset = document.getElementById('btnImportDictionary');
  const btnHeaderToggleSidebar = document.getElementById('btnHeaderToggleSidebar');
  const suggestionSidebar = document.getElementById('suggestionSidebar');

  // Drag & Drop
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer?.files?.length > 0) {
      const file = e.dataTransfer.files[0];
      const text = await file.text();
      setEditorContent(text, file.name);
    }
  });

  // Sidebar section headers (Guidelines, Knowledge) collapse on click; their action buttons do not
  document.querySelectorAll('.semantic-module-header, .sidebar-fold__head').forEach((header) => {
    header.addEventListener('click', (e) => {
      if (e.target.closest('.semantic-module-actions')) return;
      header.parentElement.classList.toggle('collapsed'); header.querySelector('.semantic-module-toggle')?.setAttribute('aria-expanded', String(!header.parentElement.classList.contains('collapsed')));
    });
  });

  // Focus tracking
  window.addEventListener('focus', () => document.body.classList.add('window-active'));
  window.addEventListener('blur', () => document.body.classList.remove('window-active'));
  if (typeof document !== 'undefined' && document.hasFocus()) {
    document.body.classList.add('window-active');
  }

  // Sidebar header toggle & Collapsed Rail
  if (btnHeaderToggleSidebar && suggestionSidebar) {
    const updateSidebarState = (collapsed) => {
      if (collapsed) {
        suggestionSidebar.classList.add('collapsed');
        btnHeaderToggleSidebar.classList.remove('active');
      } else {
        suggestionSidebar.classList.remove('collapsed');
        btnHeaderToggleSidebar.classList.add('active');
      }
      btnHeaderToggleSidebar.style.background = '';
      btnHeaderToggleSidebar.style.color = '';
      setTimeout(() => {
        const ed = window.__monacoEditorInstance || null;
        if (ed?.layout) ed.layout();
      }, 210);
    };

    btnHeaderToggleSidebar.addEventListener('click', () => {
      const isCurrentlyCollapsed = suggestionSidebar.classList.contains('collapsed');
      updateSidebarState(!isCurrentlyCollapsed);
    });

    // Editor right-click menu: "maximize" folds the panel to its compact rail; "default" opens it at the default width
    window.addEventListener('app:editorWidth', (e) => {
      const mode = e.detail?.mode;
      if (mode === 'maximize') {
        updateSidebarState(true);
      } else if (mode === 'default') {
        document.documentElement.style.setProperty(SIDEBAR_PANE.cssVar, `${SIDEBAR_PANE.defaultWidth}px`);
        saveLayoutSize(SIDEBAR_PANE.storageKey, SIDEBAR_PANE.defaultWidth);
        updateSidebarState(false);
      }
    });

    // The settings page chooses whether the panel starts open or closed (Sidebar tab, "Panel top" card)
    if (readStorage(STORAGE_KEYS.SIDEBAR_START_STATE) === 'closed') updateSidebarState(true);

    const btnRailExpand = document.getElementById('btnRailExpand');
    if (btnRailExpand) {
      btnRailExpand.addEventListener('click', () => updateSidebarState(false));
    }

    const btnRailGuideline = document.getElementById('btnRailGuideline');
    const btnRailKnowledge = document.getElementById('btnRailKnowledge');

    if (btnRailGuideline) {
      btnRailGuideline.addEventListener('click', () => {
        updateSidebarState(false);
        const card = document.getElementById('guidelineModuleCard');
        if (card) {
          card.classList.remove('collapsed');
          card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    if (btnRailKnowledge) {
      btnRailKnowledge.addEventListener('click', () => {
        updateSidebarState(false);
        const card = document.getElementById('knowledgeModuleCard');
        if (card) {
          card.classList.remove('collapsed');
          card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }
  }

  if (btnResetGoal) {
    btnResetGoal.addEventListener('click', async () => {
      await resetGoalProfile();
      showToast(t('toast_guideline_reset'), 'info');
    });
  }

  if (btnInsertTemplate) {
    btnInsertTemplate.addEventListener('click', async () => {
      await insertActiveTemplate((text) => {
        setEditorContent(text, 'template.md');
        showToast(t('toast_template_inserted'), 'info');
      });
    });
  }

  if (btnAddSlot) {
    const handleAddSlot = async () => {
      const res = await addKnowledgeSlot();
      if (res?.success) {
        // Show what was just set: open the Knowledge card (search collapses it to make room for results)
        document.getElementById('knowledgeModuleCard')?.classList.remove('collapsed');
        showToast(t('toast_kb_updated', { count: res.totalCount, slots: res.slots?.length || 0 }), 'success');
        // The engine status event sets the lamp; only confirm it when something is indexed
        if (res.totalCount > 0) setLedStatus('kb', true, led('led_kb_indexed', { count: res.totalCount.toLocaleString() }));
      }
    };
    btnAddSlot.addEventListener('click', handleAddSlot);
  }

  // Drop files on the Knowledge card: each file becomes one slot, like Add files
  enableFileDrop(document.getElementById('knowledgeModuleCard'), async (paths) => {
    let added = null;
    let importMode;
    for (const p of paths) {
      const res = await addKnowledgeSlot(p, importMode);
      if (res?.canceled) break;
      if (res?.success) {
        added = res;
        importMode = res.importMode ?? importMode;
      }
    }
    if (added) {
      document.getElementById('knowledgeModuleCard')?.classList.remove('collapsed');
      showToast(t('toast_kb_updated', { count: added.totalCount, slots: added.slots?.length || 0 }), 'success');
      if (added.totalCount > 0) setLedStatus('kb', true, led('led_kb_indexed', { count: added.totalCount.toLocaleString() }));
    }
  });

  // Drop files on the Guideline card: loads them as the preset, like Add files there
  enableFileDrop(document.getElementById('guidelineModuleCard'), async (paths) => {
    await importDictionary(paths);
  });

  if (btnClearAllSlots) {
    btnClearAllSlots.addEventListener('click', async () => {
      // Unload All always asks, whatever the close-confirmation setting says
      const count = Number(document.getElementById('knowledgeSlotsCountBadge')?.textContent?.match(/\d+/)?.[0] || 0);
      const confirmed = await showConfirmModal({
        title: t('confirm_unload_all_title'),
        message: t('confirm_unload_all_message', { count: String(count) }),
        confirmText: t('btn_unload_all_confirm'),
        cancelText: t('btn_keep_open'),
        type: 'warning'
      });
      if (!confirmed) return;
      await clearAllKnowledgeSlots();
      showToast(t('toast_all_slots_unloaded'), 'info');
      setLedStatus('kb', 'standby', led('led_kb_unloaded'));
    });
  }

  if (btnImportPreset) {
    const handleImportPreset = async () => {
      const res = await changeGoalProfile();
      if (res?.success) {
        const profileName = res.profile?.domain_name || res.fileName || t('active_guideline_preset_label');
        showToast(t('toast_goal_set', { name: profileName }), 'success');
        setLedStatus('guideline', true, led('led_guideline_loaded', { profile: profileName }));
      }
      setTimeout(() => focusEditor(), 50);
    };
    btnImportPreset.addEventListener('click', handleImportPreset);
  }

  const btnSaveAs = document.getElementById('btnSaveAs');
  const btnSaveAll = document.getElementById('btnSaveAll');

  // Save button: a press opens or closes the menu (AutoSave, Save As, Save All). It closes on any outside click, Esc, or item pick.
  const saveDropdown = document.querySelector('.save-dropdown-container');
  const saveDropdownMenu = saveDropdown?.querySelector('.save-dropdown-menu');
  // The menu moves to <body>: inside the toolbar, a fixed position is measured from the toolbar (it is a container), not the window
  if (saveDropdownMenu) document.body.appendChild(saveDropdownMenu);
  let saveMenuPinned = false;
  const setSaveMenuOpen = (isOpen) => {
    if (isOpen && saveDropdown && saveDropdownMenu) {
      const rect = saveDropdown.getBoundingClientRect();
      saveDropdownMenu.style.top = `${rect.bottom + 4}px`;
      saveDropdownMenu.style.left = `${rect.left}px`;
    }
    if (!isOpen) saveMenuPinned = false;
    saveDropdown?.classList.toggle('open', isOpen);
    saveDropdownMenu?.classList.toggle('open', isOpen);
    document.getElementById('btnSaveMenu')?.setAttribute('aria-expanded', String(isOpen));
  };
  // Left part saves at once; while AutoSave is pending (no file yet) it asks for a location instead
  btnSave?.addEventListener('click', async () => {
    setSaveMenuOpen(false);
    await commandManager.executeCommand(btnSave.dataset.autosaveState === 'pending' ? 'file.saveAs' : 'file.save');
    setTimeout(() => focusEditor(), 50);
  });
  // Hover opens the menu. Leaving both the arrow and the menu closes it after a short delay, so the pointer can cross the gap. A click on the arrow pins it open until an item, outside click or Esc closes it.
  let saveMenuCloseTimer = null;
  const cancelSaveMenuClose = () => {
    clearTimeout(saveMenuCloseTimer);
    saveMenuCloseTimer = null;
  };
  const scheduleSaveMenuClose = () => {
    cancelSaveMenuClose();
    saveMenuCloseTimer = setTimeout(() => {
      if (!saveMenuPinned) setSaveMenuOpen(false);
    }, 150);
  };
  [saveDropdown, saveDropdownMenu].forEach((el) => {
    el?.addEventListener('pointerenter', () => {
      cancelSaveMenuClose();
      setSaveMenuOpen(true);
    });
    el?.addEventListener('pointerleave', scheduleSaveMenuClose);
  });
  document.getElementById('btnSaveMenu')?.addEventListener('click', (e) => {
    e.stopPropagation();
    saveMenuPinned = true;
    setSaveMenuOpen(true);
  });
  // The AutoSave switch keeps the menu open so the state can be read and changed in one go
  saveDropdownMenu?.querySelectorAll('.save-dropdown-item:not(.autosave-menu-item)').forEach((item) => {
    item.addEventListener('click', () => setSaveMenuOpen(false));
  });
  document.addEventListener('click', (e) => {
    if (saveDropdown && !saveDropdown.contains(e.target) && !saveDropdownMenu?.contains(e.target)) setSaveMenuOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setSaveMenuOpen(false);
  });

  // The menu's Save item does what the Save button does: save now, or ask for a location while AutoSave is pending
  document.getElementById('btnSaveFile')?.addEventListener('click', async () => {
    await commandManager.executeCommand(btnSave?.dataset.autosaveState === 'pending' ? 'file.saveAs' : 'file.save');
    setTimeout(() => focusEditor(), 50);
  });

  // Save As and Save All run the same commands as File > Save As / Save All (menuBarController.ts)
  btnSaveAs?.addEventListener('click', async () => {
    await commandManager.executeCommand('file.saveAs');
    setTimeout(() => focusEditor(), 50);
  });

  btnSaveAll?.addEventListener('click', async () => {
    // Disabled below two tabs; the item stays hoverable so its tooltip can say why
    if (btnSaveAll.classList.contains('disabled')) return;
    await commandManager.executeCommand('file.saveAll');
    setTimeout(() => focusEditor(), 50);
  });
}
