/**
 * Settings > Sidebar > EMBEDDING MODELS: the model folder (App data or My folder) and the "use models placed in my
 * folder" switch. The value is kept by the main process (main/embeddingModelStore.ts), not in localStorage, because
 * the main process resolves every model file path. After each change the downloaded list is read from the folder again.
 */
import { t } from '../../core/i18n.js';
import { showToast } from '../notifications/toastManager.js';
import { refreshDownloadedModelIds } from '../../search/embeddingModels.js';
import { notifyEmbeddingModelsChanged } from '../../search/searchLocalAi.js';
import { setSettingRowLocked } from './settingsLocks.js';
import { renderStoragePlaces } from './storagePlaces';

const REFUSED_KEYS = {
  'inside-app-data': 'model_folder_refused_inside_app_data',
  'inside-app': 'model_folder_refused_inside_app',
  missing: 'model_folder_refused_missing',
  'not-absolute': 'model_folder_refused_missing'
};

/** The message for a custom folder that cannot be used now, or '' */
export function folderProblemKey(state) {
  if (state?.mode !== 'custom' || !state.problem) return '';
  return state.problem === 'inside-app-data' || state.problem === 'inside-app' ? 'model_folder_problem_inside' : 'model_folder_problem_missing';
}

export function initModelFolderSettings() {
  const api = window.engineAPI;
  const folderSelect = document.getElementById('modalModelFolderSelect');
  const chooseButton = document.getElementById('btnChooseModelFolder');
  const pathLine = document.getElementById('modelFolderPath');
  const problemLine = document.getElementById('modelFolderProblem');
  const placedSelect = document.getElementById('modalUserPlacedModelsSelect');
  const placedReason = document.getElementById('userPlacedModelsReason');
  if (!folderSelect || !api?.getModelFolder) return;

  let current = null;

  const show = (state) => {
    current = state;
    folderSelect.value = state.mode;
    if (chooseButton) chooseButton.hidden = state.mode !== 'custom';
    if (pathLine) pathLine.textContent = state.path;
    const problem = folderProblemKey(state);
    if (problemLine) {
      problemLine.hidden = !problem;
      problemLine.textContent = problem ? t(problem) : '';
    }
    if (placedSelect) {
      placedSelect.value = state.listUserPlaced ? 'on' : 'off';
      setSettingRowLocked('modalUserPlacedModelsSelect', state.mode !== 'custom');
    }
    if (placedReason) placedReason.hidden = state.mode === 'custom';
  };

  const applied = async (state, changedFolder) => {
    show(state);
    await refreshDownloadedModelIds();
    notifyEmbeddingModelsChanged();
    void renderStoragePlaces();
    if (changedFolder) showToast(t('model_folder_changed'), 'info');
  };

  const choose = async () => {
    const result = await api.chooseModelFolder().catch(() => null);
    if (!result || result.canceled) {
      if (current) show(current);
      return;
    }
    if (result.refused) {
      showToast(t(REFUSED_KEYS[result.refused] ?? 'model_folder_refused_missing'), 'error');
      show(result);
      return;
    }
    await applied(result, true);
  };

  folderSelect.addEventListener('change', async () => {
    if (folderSelect.value === current?.mode) return;
    if (folderSelect.value === 'custom') {
      await choose();
      return;
    }
    const state = await api.useAppModelFolder().catch(() => null);
    if (state) await applied(state, true);
    else if (current) show(current);
  });
  chooseButton?.addEventListener('click', () => void choose());
  placedSelect?.addEventListener('change', async () => {
    const state = await api.setListUserPlacedModels(placedSelect.value === 'on').catch(() => null);
    if (state) await applied(state, false);
    else if (current) show(current);
  });
  window.addEventListener('app:languageChanged', () => current && show(current));

  void api.getModelFolder().then(show).catch(() => {});
}
