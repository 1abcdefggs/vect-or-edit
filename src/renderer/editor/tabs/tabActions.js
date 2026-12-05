import { getEditorInstance } from '../core/editorCore.js';
import { getActiveTab, createNewTab, getTabFormat, getDefaultDocumentFormat } from './tabState.js';
import { withFormatExtension } from '../../../shared/documentFormat';
import { writeDraft } from '../io/draftStore.js';
import { editorEvents } from '../core/editorEvents.js';

export function extractSelectionToNewTab(mode = 'copy') {
  const monacoEditorInstance = getEditorInstance();
  if (!monacoEditorInstance) return;
  const selection = monacoEditorInstance.getSelection();
  if (!selection || selection.isEmpty()) return;

  const model = monacoEditorInstance.getModel();
  if (!model) return;

  const text = model.getValueInRange(selection);
  if (!text) return;

  if (mode === 'cut') {
    monacoEditorInstance.executeEdits('extract-cut', [{
      range: selection,
      text: '',
      forceMoveMarkers: true
    }]);
  }

  const activeTab = getActiveTab();
  const sourceTitle = activeTab ? activeTab.title.replace(/\.[^/.]+$/, '') : 'Doc';
  // The extracted text keeps the format of the document it came from
  const newTitle = withFormatExtension(`${sourceTitle}_extracted`, activeTab ? getTabFormat(activeTab) : getDefaultDocumentFormat());
  const extracted = createNewTab(newTitle, text);
  if (extracted) {
    extracted.isUnsavedCopy = true;
    writeDraft(extracted);
  }
}

export function duplicateCurrentTab() {
  const activeTab = getActiveTab();
  if (!activeTab || !activeTab.model) return;

  const content = activeTab.model.getValue();
  const baseTitle = activeTab.title.replace(/\.[^/.]+$/, '');
  const ext = activeTab.title.includes('.') ? `.${activeTab.title.split('.').pop()}` : '.md';
  const newTitle = `${baseTitle}_copy${ext}`;

  const copy = createNewTab(newTitle, content);
  if (copy) {
    copy.isUnsavedCopy = true;
    writeDraft(copy);
  }
}

// Bind event bus listeners
editorEvents.on('extractSelectionToNewTab', (mode) => extractSelectionToNewTab(mode));
editorEvents.on('duplicateCurrentTab', () => duplicateCurrentTab());
