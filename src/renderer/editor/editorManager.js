/**
 * Master Editor Facade & Orchestrator
 * Provides unified access to all deep modules in the editor subsystem.
 */

import { editorEvents } from './core/editorEvents.js';
import {
  tabs,
  activeTabId,
  createNewTab,
  createBlankTab,
  switchTab,
  closeTab,
  openDocument,
  renderTabs,
  getActiveTab,
  markActiveTabSaved,
  extractSelectionToNewTab,
  duplicateCurrentTab,
  triggerRpgSavedExpFloat
} from './tabs/tabManager.js';

import {
  initAutoSaveControls,
  triggerAdaptiveAutoSave,
  updateAutoSaveUI
} from './ui/autoSaveManager.js';

import {
  initEditor,
  updateOptions as updateEditorOptions,
  applyCanvasTone as applyEditorCanvasTone,
  setEditorContent,
  insertTextIntoEditor,
  applyAiOutputToEditor,
  getEditorInstance,
  focusEditor,
  getCurrentContent,
  triggerRefreshLinter as refreshLinter,
  getMonaco,
  TONE_COLORS
} from './core/editorCore.js';
import { DOCUMENT_FORMATS, formatOfName } from '../../shared/documentFormat';

import { updateStatusBar, setDocumentFormat } from './ui/statusBarManager.js';
import { initMemoryMonitor } from './monitor/memoryMonitor.js';
import { discardDraft } from './io/draftStore.js';
import { saveTextToFile } from './io/fileIO.js';
import { exportWorkspaceBundle, hasUnsavedTabs, importWorkspaceBundle } from './io/bundleManager.js';

// Global Event Orchestration
editorEvents.on('createNewTab', () => {
  createNewTab();
});

editorEvents.on('setEditorContentRequest', ({ text, fileName }) => {
  const currentTab = getActiveTab();
  // A tab with a file is never reused, even when empty: autosave would write the opened text into that file
  if (currentTab && !currentTab.filePath && currentTab.model.getValue().trim().length === 0) {
    currentTab.model.setValue(text);
    if (fileName) {
      currentTab.title = fileName;
      // The reused tab takes the language of the new name, as a new tab would
      getMonaco()?.editor.setModelLanguage(currentTab.model, DOCUMENT_FORMATS[formatOfName(fileName)].languageId);
    }
    currentTab.isDirty = false;
    currentTab.isUnsavedCopy = false;
    currentTab.encoding = 'UTF-8';
    discardDraft(currentTab);
    renderTabs();
    editorEvents.emit('onStatusBarUpdateNeeded');
  } else {
    createNewTab(fileName, text);
  }
  const ed = getEditorInstance();
  if (ed) ed.focus();
});

editorEvents.on('onStatusBarUpdateNeeded', () => {
  updateStatusBar();
  setDocumentFormat({ encoding: getActiveTab()?.encoding });
});

// Re-export full API surface for backwards compatibility
export {
  tabs,
  activeTabId,
  updateAutoSaveUI,
  initAutoSaveControls,
  triggerAdaptiveAutoSave,
  createNewTab,
  createBlankTab,
  switchTab,
  closeTab,
  openDocument,
  triggerRpgSavedExpFloat,
  renderTabs,
  getActiveTab,
  markActiveTabSaved,
  extractSelectionToNewTab,
  duplicateCurrentTab,
  initEditor,
  updateStatusBar,
  focusEditor,
  getEditorInstance,
  insertTextIntoEditor,
  applyAiOutputToEditor,
  setEditorContent,
  saveTextToFile,
  updateEditorOptions,
  TONE_COLORS,
  applyEditorCanvasTone,
  initMemoryMonitor,
  getCurrentContent,
  refreshLinter,
  exportWorkspaceBundle,
  importWorkspaceBundle,
  hasUnsavedTabs
};
