import { samePath, holdersOf, confirmTakePath, releasePath } from '../io/openDocuments.js';
import { holdWritesOf } from '../io/writeQueue.js';
import { editorEvents } from '../core/editorEvents.js';
import { readStorage } from '../../core/storage.js';
import { getEditorInstance, getMonaco } from '../core/editorCore.js';
import { triggerAdaptiveAutoSave } from '../ui/autoSaveManager.js';
import { scheduleDraft, discardDraft, renewDraft, writeDraft } from '../io/draftStore.js';
import { t } from '../../core/i18n.js';
import { STORAGE_KEYS, DEFAULTS } from '../../core/constants.js';
import { nextFreeName, sanitizeNameTokens } from '../../../shared/documentName';
import { showToast } from '../../ui/notifications/toastManager.js';
import { showChoiceModal } from '../../ui/notifications/confirmModal.js';
import { confirmClose } from '../../ui/notifications/closeGuard.js';
import {
  DOCUMENT_FORMATS,
  formatOfName,
  otherFormat,
  toDocumentFormat,
  withFormatExtension
} from '../../../shared/documentFormat';
import jaLocale from '../../locales/ja.json';
import enLocale from '../../locales/en.json';

// The welcome document in every locale, read from the dictionaries (not hardcoded).
// Only an exact, unedited copy is swapped on a language change: anything the user typed must never be replaced.
const WELCOME_TEXTS = [enLocale, jaLocale].map(dict => dict.initial_document_content);
const WELCOME_TITLES = [enLocale, jaLocale].map(dict => dict.initial_document_title);

export let tabs = [];
export let activeTabId = null;
let tabCounter = 1;
/** True while text is loaded into a tab (a file reload, or the welcome document in another language): not an edit. */
let isLoadingText = false;

export function getActiveTab() {
  return tabs.find(t => t.id === activeTabId) || null;
}

/** The format new documents start in: the stored choice (first-run setup or Settings), Markdown when none. */
const NAME_IDS = ['doc', 'untitled', 'memo'];

/** The name new documents start with: doc, untitled or memo (the label is in the dictionary) */
export function getDefaultDocumentName() {
  const stored = readStorage(STORAGE_KEYS.DOCUMENT_NAME);
  return NAME_IDS.includes(stored) ? stored : DEFAULTS.DOCUMENT_NAME;
}

export function getDefaultDocumentFormat() {
  return toDocumentFormat(readStorage(STORAGE_KEYS.DOCUMENT_FORMAT));
}

/** The name of a new document: the chosen parts (name, number, date, time, text) in the chosen order, not used by an open tab */
function generateDefaultDocumentTitle() {
  const used = new Set(tabs.filter(tab => tab.title).map(tab => tab.title.replace(/\.(md|txt)$/i, '')));
  const name = nextFreeName(getDefaultNameTokens(), {
    name: t(`doc_name_${getDefaultDocumentName()}`),
    text: readStorage(STORAGE_KEYS.DOCUMENT_NAME_TEXT) || '',
    now: new Date()
  }, used);
  return `${name}${DOCUMENT_FORMATS[getDefaultDocumentFormat()].extension}`;
}

/** The parts of a new document's name, in order (see src/shared/documentName.ts) */
export function getDefaultNameTokens() {
  try {
    return sanitizeNameTokens(JSON.parse(readStorage(STORAGE_KEYS.DOCUMENT_NAME_TOKENS) || 'null'));
  } catch {
    return sanitizeNameTokens(null);
  }
}

/** A user's new document is empty; only the very first document of a session shows the welcome text. */
export function createBlankTab() {
  return createNewTab(null, '');
}

export function createNewTab(title = null, initialContent = null, filePath = null, tabId = null) {
  const monaco = getMonaco();
  if (!monaco) return null;

  // A restored id that is already in use gets a new one
  const id = (!tabs.some((t) => t.id === tabId) && tabId) || `tab_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
  // The first document of a session is the welcome document: it is named after the guide, not Doc-N
  const isWelcomeTab = title === null && initialContent === null && tabs.length === 0;
  const tabTitle = title || (isWelcomeTab
    ? withFormatExtension(t('initial_document_title'), getDefaultDocumentFormat())
    : generateDefaultDocumentTitle());
    const contentToSet = initialContent !== null ? initialContent : (t('initial_document_content'));
  // The file name decides the format: .txt is plain text, everything else is Markdown
  const model = monaco.editor.createModel(contentToSet, DOCUMENT_FORMATS[formatOfName(tabTitle)].languageId);

  model.onDidChangeContent((e) => {
    if (isLoadingText) return;
    const tab = tabs.find(t => t.id === id);
    if (tab && !tab.isDirty) {
      tab.isDirty = true;
      editorEvents.emit('onTabRenderNeeded');
    }
    // Only a typed Enter counts (a line break with the auto-indent that follows it); a paste of several lines does not save at once
    const hasLineBreak = e?.changes ? e.changes.some(c => /^\r?\n[ \t]*$/.test(c.text || '')) : false;
    if (tab) {
      scheduleDraft(tab);
      triggerAdaptiveAutoSave(tab, hasLineBreak);
    }
    if (activeTabId === id) {
      editorEvents.emit('onStatusBarUpdateNeeded', tab ? tab.title : null);
    }
  });

  const tabObj = {
    id,
    title: tabTitle,
    model,
    filePath,
    isDirty: false
  };

  tabs.push(tabObj);
  editorEvents.emit('onTabRenderNeeded');
  switchTab(id);
  return tabObj;
}

/** Puts the text of the file into a clean tab. A reload is not an edit. */
function reloadTab(tab, text) {
  if (tab.model.getValue() === text) return;
  isLoadingText = true;
  try {
    tab.model.setValue(text);
  } finally {
    isLoadingText = false;
  }
}

/** Shows an opened file. One tab per file: a file already open is shown, not opened twice. */
export function openDocument({ content, fileName, filePath, keepsPath, encoding = 'UTF-8' }) {
  const path = keepsPath ? filePath : null;
  const holder = path && tabs.find((tab) => samePath(tab.filePath, path));
  if (holder) {
    if (!holder.isDirty) {
      reloadTab(holder, content);
      holder.encoding = encoding;
    }
    switchTab(holder.id);
    return holder;
  }
  const previous = getActiveTab();
  const opened = createNewTab(fileName, content, path);
  if (opened) {
    opened.encoding = encoding;
    editorEvents.emit('onStatusBarUpdateNeeded', opened.title);
  }
  // An empty tab without a file makes way for the opened one
  if (opened && previous && !previous.filePath && previous.model.getValue().trim() === '') {
    previous.isDirty = false;
    previous.isUnsavedCopy = false;
    discardDraft(previous);
    closeUntouchedTab(previous);
  }
  return opened;
}

/** Removes a tab the user has not typed in (the welcome document, once drafts are restored). */
export function closeUntouchedTab(tab) {
  const index = tabs.indexOf(tab);
  if (index === -1 || tab.isDirty || tab.filePath || tabs.length < 2) return;
  tabs.splice(index, 1);
  tab.model?.dispose();
  if (activeTabId === tab.id) switchTab(tabs[tabs.length - 1].id);
  else editorEvents.emit('onTabRenderNeeded');
}

export function switchTab(tabId) {
  const tab = tabs.find(t => t.id === tabId);
  const monacoEditorInstance = getEditorInstance();
  if (!tab || !monacoEditorInstance) return;

  activeTabId = tabId;
  monacoEditorInstance.setModel(tab.model);
  editorEvents.emit('onStatusBarUpdateNeeded', tab.title);
  editorEvents.emit('onTabRenderNeeded');
  monacoEditorInstance.focus();
}

/** Tabs being closed: a second request for the same tab does nothing */
const closing = new Set();

export async function closeTab(tabId, e) {
  if (e) e.stopPropagation();
  if (closing.has(tabId)) return;
  closing.add(tabId);
  try {
    await closeOnce(tabId);
  } finally {
    closing.delete(tabId);
  }
}

async function closeOnce(tabId) {
  const closingTab = tabs.find(t => t.id === tabId);
  if (!closingTab) return;

  // Unsaved changes are always asked about, whatever the "confirm before closing" setting says: Cancel keeps the tab.
  // A saved tab only gets the plain "close?" check, which that setting can turn off.
  let shouldSave = false;
  // A copy that was never saved (duplicate, extract, bundle) has no file either: its text counts as unsaved
  const unsavedCopy = !closingTab.filePath && closingTab.isUnsavedCopy && closingTab.model.getValue() !== '';
  if (closingTab.isDirty || unsavedCopy) {
    const choice = await showChoiceModal({
      title: t('close_tab_unsaved_title'),
      message: t('close_tab_unsaved_message', { name: closingTab.title }),
      cancelText: t('btn_keep_open'),
      type: 'warning',
      choices: [
        { id: 'save', text: t('btn_save_and_close'), primary: true },
        { id: 'discard', text: t('btn_close_without_saving'), danger: true }
      ]
    });
    if (!choice) return;
    shouldSave = choice === 'save';
  } else if (!(await confirmClose('tab', { name: closingTab.title }))) {
    return;
  }

  if (shouldSave) {
    // Without the preload API (a plain browser) the text is downloaded instead
    if (!window.engineAPI?.saveFile) {
      const { saveTextToFile } = await import('../io/fileIO.js');
      const res = await saveTextToFile(closingTab.model.getValue(), closingTab.title, formatOfName(closingTab.title) === 'text' ? 'txt' : 'md');
      if (!res?.success) return;
    } else {
      const { commitTabToFile } = await import('../io/tabCommit.js');
      const res = await commitTabToFile(closingTab);
      if (!res.ok && !res.canceled) showToast(t('save_failed'), 'error');
      // Text typed while the write was under way is not in the file: the tab stays
      if (!res.ok || closingTab.isDirty) return;
    }
  }

  // Other tabs may have been closed while the question or the save was open
  const index = tabs.indexOf(closingTab);
  if (index === -1) return;
  discardDraft(closingTab);
  tabs.splice(index, 1);
  if (closingTab && closingTab.model) {
    closingTab.model.dispose();
  }

  if (tabs.length === 0) {
    createBlankTab();
  } else if (activeTabId === tabId) {
    const nextIndex = Math.max(0, index - 1);
    switchTab(tabs[nextIndex].id);
  } else {
    editorEvents.emit('onTabRenderNeeded');
  }
}

export function duplicateTab(tabId = activeTabId) {
  const sourceTab = tabs.find(t => t.id === tabId) || getActiveTab();
  if (!sourceTab || !sourceTab.model) return null;
  const content = sourceTab.model.getValue();
  const baseTitle = sourceTab.title.replace(/\.[^/.]+$/, '');
  const ext = sourceTab.title.includes('.') ? sourceTab.title.split('.').pop() : 'md';
  const newTitle = `${baseTitle}-copy.${ext}`;
  const copy = createNewTab(newTitle, content, null);
  if (copy) {
    copy.isUnsavedCopy = true;
    writeDraft(copy);
  }
  return copy;
}

/** The format of a tab, from its language mode (the single source of truth, kept in step with the file name). */
export function getTabFormat(tab) {
  return tab?.model?.getLanguageId() === DOCUMENT_FORMATS.text.languageId ? 'text' : 'markdown';
}

/**
 * Switches one tab between Markdown and Text: the language mode, the extension of its name and, for a saved tab,
 * the extension of its path. A saved tab is marked as changed, so the next save writes the file under the new extension
 * (the old file is left where it is).
 * @returns {boolean} true when the format changed
 */
export function setTabFormat(tab, format, { notify = true } = {}) {
  const monaco = getMonaco();
  if (!monaco || !tab?.model || getTabFormat(tab) === format) return false;

  // A saved tab moves to a new extension: another tab may already hold that path
  const target = tab.filePath ? withFormatExtension(tab.filePath, format) : null;
  const holders = target ? holdersOf(tabs, target, tab) : [];
  if (holders.length > 0) {
    void confirmTakePath(target).then(async (agreed) => {
      if (!agreed) return;
      const release = await holdWritesOf(holders);
      try {
        await releasePath(holders);
        setTabFormat(tab, format, { notify });
      } finally {
        release();
      }
    });
    return false;
  }
  monaco.editor.setModelLanguage(tab.model, DOCUMENT_FORMATS[format].languageId);
  tab.title = withFormatExtension(tab.title, format);
  if (tab.filePath) {
    tab.filePath = withFormatExtension(tab.filePath, format);
    tab.isDirty = true;
  }
  // The draft carries the name and the path, which just changed
  if (tab.isDirty || tab.isUnsavedCopy) writeDraft(tab);
  editorEvents.emit('onTabRenderNeeded');
  editorEvents.emit('onStatusBarUpdateNeeded', tab.title);
  if (notify) showToast(t('format_switched', { name: tab.title }), 'info');
  return true;
}

/** The one-click switch: the active tab goes to the other format. */
export function toggleActiveTabFormat() {
  const tab = getActiveTab();
  if (tab) setTabFormat(tab, otherFormat(getTabFormat(tab)));
}

/** After first-run setup: documents that were never saved follow the chosen format (the welcome document included). */
export function applyFormatToUnsavedTabs(format) {
  tabs.filter((tab) => !tab.filePath && !tab.isDirty).forEach((tab) => setTabFormat(tab, format, { notify: false }));
}

/** @param {string} [written] the text that was written; text typed since then keeps the tab changed and drafted */
export function markActiveTabSaved(savedFilePath, tab = getActiveTab(), written = undefined) {
  if (tab) {
    tab.isDirty = written !== undefined && tab.model.getValue() !== written;
    if (savedFilePath) {
      tab.filePath = savedFilePath;
      // Files are always written as UTF-8
      tab.encoding = 'UTF-8';
      tab.noAutoSave = false;
      tab.isUnsavedCopy = false;
      const baseName = savedFilePath.split(/[/\\]/).pop();
      if (baseName) tab.title = baseName;
    }
    if (tab.isDirty) renewDraft(tab);
    else discardDraft(tab);
    editorEvents.emit('onTabRenderNeeded');
    editorEvents.emit('triggerRpgSavedExpFloat', tab.id);
    editorEvents.emit('onStatusBarUpdateNeeded', tab.title);
  }
}

// Listen for language switch and update welcome doc if user hasn't modified it
if (typeof window !== 'undefined') {
  window.addEventListener('app:languageChanged', () => {
    tabs.forEach(tab => {
      if (tab.model) {
        const currentVal = tab.model.getValue();
        if (WELCOME_TEXTS.includes(currentVal)) {
          const newContent = t('initial_document_content');
          if (newContent === currentVal) return;
          // A language swap is not an edit: it must not mark the tab dirty or start AutoSave
          isLoadingText = true;
          try {
            tab.model.setValue(newContent);
          } finally {
            isLoadingText = false;
          }
          tab.isDirty = false;
          // The file name follows the text, but only while it is still the untouched welcome name
          const base = String(tab.title).replace(/\.(md|markdown|txt)$/i, '');
          if (!tab.filePath && WELCOME_TITLES.includes(base)) {
            tab.title = withFormatExtension(t('initial_document_title'), formatOfName(tab.title));
            editorEvents.emit('onStatusBarUpdateNeeded', tab.title);
          }
          editorEvents.emit('onTabRenderNeeded');
        }
      }
    });
  });
}
