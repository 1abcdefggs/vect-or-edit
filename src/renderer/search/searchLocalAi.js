import { t, tLog } from '../core/i18n.js';
import { readStorage, removeStorage, writeStorage } from '../core/storage.js';
import { setLedStatus, led } from '../core/statusManager.js';
import { i18n } from '../core/i18n.js';
import { STORAGE_KEYS, DEFAULTS } from '../core/constants.js';
import { markModelDownloaded, getActiveModelId, refreshDownloadedModelIds, keepEarlierDefaultModel, hasModelStore } from './embeddingModels.js';
import { attachModelStoreRelay, isModelStoreMessage } from './modelStoreRelay.js';
import { showToast } from '../ui/notifications/toastManager.js';

let isLocalAiReady = false;
let isLocalAiDownloading = false;
// The model that last reported ready. transformers.js sends "done" once per downloaded file and "ready" more than once,
// so the ready line (and the pipeline log) is written once per model, not once per message
let lastReadyModel = null;
// The model asked for in the last init request, and the files already written to the log for it.
// The log keeps milestones only (start, each file, then ready or error from setLedStatus); the percentage stays on the LED and the settings bar
let loadingModel = null;
const loggedModelFiles = new Set();
let embeddingWorker = null;
let isWorkerInitialized = false;

// The model of the newest init request; a download that ends after another one was asked for does not switch back
let wantedModel = null;
// Settles when the old browser cache has been copied into the model folder (once per start); model loads wait for it,
// so a model being copied is not downloaded at the same time
let resolveMigration = () => {};
const migrationDone = new Promise((resolve) => { resolveMigration = resolve; });

/** Tell the model list (settings) to re-render its Download / Use / Active states. */
export function notifyEmbeddingModelsChanged() {
  window.dispatchEvent(new CustomEvent('app:embeddingModelsChanged'));
}

/** Ask the worker to fetch a model's files without switching the active model. */
export function requestEmbeddingModelDownload(modelId) {
  if (!embeddingWorker) return;
  void migrationDone.then(() => embeddingWorker?.postMessage({ type: 'download', model: modelId, requestId: `download_${Date.now()}` }));
}

/** The last search is sent again: the model changed what can be found */
function searchInputsChanged() {
  window.dispatchEvent(new CustomEvent('app:searchInputsChanged'));
}

// The main process loads the model into the search process and decides which dictionaries fit it.
// The truncation switch (settings page) goes along: 'off' stops it from cutting vectors to a shorter length
async function announceModel(modelId) {
  try {
    const reply = await window.engineAPI?.setEmbeddingModel?.(modelId, readStorage(STORAGE_KEYS.EMBEDDING_TRUNCATION) !== 'off');
    window.dispatchEvent(new CustomEvent('app:slotCompatChanged'));
    return reply?.model ? reply : { model: 'failed', error: reply?.error };
  } catch (err) {
    return { model: 'failed', error: String(err?.message || err) };
  }
}

/** Asks for the model; the worker downloads it first when the search process does not have its files */
async function loadModel(model) {
  const reply = await announceModel(model);
  // WHY: another model was chosen meanwhile, so this answer is about one that nobody waits for
  if (wantedModel !== model) return loadWanted();
  if (reply.model === 'ready') modelReady(model);
  else if (reply.model === 'not-downloaded') embeddingWorker?.postMessage({ type: 'init', model });
  else modelFailed(reply.error || reply.model);
}

function loadWanted() {
  loadingModel = wantedModel;
  loggedModelFiles.clear();
  return loadModel(wantedModel);
}

async function afterDownload(model) {
  await markModelDownloaded(model);
  notifyEmbeddingModelsChanged();
  if (wantedModel !== model) return loadWanted();
  const reply = await announceModel(model);
  if (wantedModel !== model) return loadWanted();
  // WHY no second download: files that were just fetched and are still missing could not be stored
  if (reply.model === 'ready') modelReady(model);
  else modelFailed(reply.error || reply.model);
}

function modelReady(loadedModel) {
  isLocalAiDownloading = false;
  if (isLocalAiReady && lastReadyModel === loadedModel) {
    searchInputsChanged();
    return;
  }
  lastReadyModel = loadedModel;
  isLocalAiReady = true;
  // WHY stored: an install that runs on a model without having chosen it must not move when the default changes
  // or another model is downloaded
  if (!readStorage(STORAGE_KEYS.LOCAL_EMBEDDING_MODEL)) {
    try {
      writeStorage(STORAGE_KEYS.LOCAL_EMBEDDING_MODEL, loadedModel);
    } catch {
      // Storage unavailable: the next start decides again
    }
  }
  window.__isLocalAiModelReady = true;
  const modelShortName = loadedModel.split('/').pop();
  setLedStatus('ai', true, led('led_ai_ready', { model: modelShortName }));
  window.dispatchEvent(new CustomEvent('app:settingsChanged'));
  window.dispatchEvent(new CustomEvent('app:aiModelProgress', { detail: { pct: 100, status: 'ready', model: loadedModel } }));
  void markModelDownloaded(loadedModel).then(notifyEmbeddingModelsChanged);

  const modalDownloadProgress = document.getElementById('modalAiDownloadProgress');
  if (modalDownloadProgress) modalDownloadProgress.style.display = 'none';
  const localAiStatusBadge = document.getElementById('localAiStatusBadge');
  if (localAiStatusBadge) {
    localAiStatusBadge.textContent = `${i18n.local_ai_ready || 'Local AI: Ready'} (${modelShortName})`;
    localAiStatusBadge.style.color = 'var(--success-color, #10b981)';
  }
  const btnInitLocalAi = document.getElementById('btnInitLocalAi');
  if (btnInitLocalAi) btnInitLocalAi.style.display = 'none';
  searchInputsChanged();
}

function modelFailed(error) {
  isLocalAiDownloading = false;
  // WHY forgotten: the LED shows the error now, so going back to the earlier model must report it ready again
  lastReadyModel = null;
  console.warn('Embedding model reported error:', error);
  setLedStatus('ai', 'error', led('led_ai_error', { error }));
  void window.engineAPI?.isLowMemory?.().then((low) => {
    if (low) showToast(t('ai_load_low_memory'), 'error');
  });
  // The sidebar switch and the first-run setup wait for this event to leave "preparing"
  window.dispatchEvent(new CustomEvent('app:aiModelProgress', { detail: { pct: 0, status: 'error', model: loadingModel } }));
  const btnInitLocalAi = document.getElementById('btnInitLocalAi');
  if (btnInitLocalAi) {
    btnInitLocalAi.disabled = false;
    btnInitLocalAi.style.opacity = '1';
  }
  searchInputsChanged();
}

export function initLocalAiWorker() {
  if (typeof window === 'undefined') return;
  if (isWorkerInitialized && embeddingWorker) return;
  isWorkerInitialized = true;

  // The main process must know the selected model at start and on every switch
  void announceModel(getActiveModelId());
  window.addEventListener('app:embeddingTruncationChanged', () => { void announceModel(getActiveModelId()); });

  window.addEventListener('app:requestLocalAiInit', (ev) => {
    const modelToLoad = ev?.detail?.model || readStorage(STORAGE_KEYS.LOCAL_EMBEDDING_MODEL) || DEFAULTS.LOCAL_EMBEDDING_MODEL;
    wantedModel = modelToLoad;
    // WHY: another model was asked for, so the next ready reply, also of the earlier one, runs the whole ready path
    if (modelToLoad !== lastReadyModel) lastReadyModel = null;
    if (isLocalAiDownloading) {
      void announceModel(modelToLoad);
      return;
    }
    isLocalAiDownloading = true;
    loadingModel = modelToLoad;
    loggedModelFiles.clear();
    void migrationDone.then(() => loadModel(modelToLoad));
  });

  try {
    embeddingWorker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    attachModelStoreRelay(embeddingWorker);
    embeddingWorker.addEventListener('message', (e) => {
      const data = e.data || {};
      if (isModelStoreMessage(data)) return;
      const { status, error } = data;

      // 0. Old browser cache copied: the list now comes from the model folder; a model already on this device loads.
      // Until the worker reports ready, the Embedding counts as not configured
      if (status === 'migrate-done') {
        if (data.failed > 0 || data.skipped > 0) {
          console.warn(`[Embedding] The old model cache is kept: ${data.failed} file(s) could not be copied, ${data.skipped} have names the model folder does not accept`);
        } else if (data.store !== false) {
          removeStorage(STORAGE_KEYS.EMBEDDING_MODELS_DOWNLOADED);
        }
        resolveMigration();
        void refreshDownloadedModelIds().then((ids) => {
          // WHY first: the list and the load below must see the model this install stays on. The start-up announcement
          // may have named the new default; loading announces the model again, and the dictionaries are judged by that one
          keepEarlierDefaultModel(ids);
          notifyEmbeddingModelsChanged();
          const activeModel = getActiveModelId();
          if (ids.has(activeModel)) {
            window.dispatchEvent(new CustomEvent('app:requestLocalAiInit', { detail: { model: activeModel } }));
          }
        });
        return;
      }

      // A downloaded file could not be stored (folder missing, disk full): the search process then cannot load the model
      if (status === 'store-write-failed') {
        window.appendSystemLog?.(tLog('log_model_store_write_failed', { model: data.model }), 'warn');
        showToast(t('model_store_write_failed', { model: String(data.model).split('/').pop() }), 'error');
        return;
      }

      // 2a. Background download (does not change the active model)
      if (status && status.startsWith('download-') && data.model) {
        if (status === 'download-complete') {
          void markModelDownloaded(data.model).then(notifyEmbeddingModelsChanged);
        }
        window.dispatchEvent(new CustomEvent('app:embeddingModelDownload', {
          detail: {
            model: data.model,
            status: status.replace('download-', ''),
            pct: data.progress !== undefined ? Math.round(data.progress) : (status === 'download-complete' ? 100 : 0)
          }
        }));
        return;
      }

      // 2b. Global model download / lifecycle handling
      const modalDownloadProgress = document.getElementById('modalAiDownloadProgress');
      const modalDownloadFile = document.getElementById('modalAiDownloadFile');
      const modalDownloadPct = document.getElementById('modalAiDownloadPct');
      const modalDownloadBar = document.getElementById('modalAiDownloadProgressBar');
      const btnInitLocalAi = document.getElementById('btnInitLocalAi');

      if (status === 'initiate' || status === 'download' || status === 'progress') {
        const pct = data.progress !== undefined ? Math.round(data.progress) : 0;
        const fileName = data.file || t('model_files_fallback');
        const modelId = data.name || data.model || loadingModel || getActiveModelId();
        setLedStatus('ai', 'loading', led('led_ai_downloading', { pct }));
        window.dispatchEvent(new CustomEvent('app:aiModelProgress', { detail: { pct, fileName, status } }));

        // Milestones go through the shared log (time stamp, Copy and Save); a cached model sends no progress, so nothing is logged
        if (loggedModelFiles.size === 0) {
          window.appendSystemLog?.(tLog('log_model_download_start', { model: modelId }), 'info');
        }
        const fileKey = `${modelId}|${fileName}`;
        if (!loggedModelFiles.has(fileKey)) {
          loggedModelFiles.add(fileKey);
          window.appendSystemLog?.(tLog('log_model_file_fetch', { model: modelId, file: fileName }), 'info');
        }

        if (modalDownloadProgress) modalDownloadProgress.style.display = 'block';
        if (modalDownloadFile) modalDownloadFile.textContent = `${i18n.downloading_progress || 'Downloading...'} (${fileName})`;
        if (modalDownloadPct) modalDownloadPct.textContent = `${pct}%`;
        if (modalDownloadBar) modalDownloadBar.style.width = `${pct}%`;
        if (btnInitLocalAi) {
          btnInitLocalAi.disabled = true;
          btnInitLocalAi.style.opacity = '0.6';
        }

        const systemLogPanel = document.getElementById('systemLogPanel');
        if (systemLogPanel && systemLogPanel.style.display === 'none') {
          systemLogPanel.style.display = 'flex';
        }
      } else if (status === 'downloaded') {
        void afterDownload(data.model);
      } else if (status === 'error') {
        // WHY: another model was chosen while this one was fetched; its failure says nothing about that one
        if (data.model && wantedModel !== data.model) void loadWanted();
        else modelFailed(error);
      }
    });
    embeddingWorker.postMessage({ type: 'migrate', store: hasModelStore(), requestId: `migrate_${Date.now()}` });
  } catch (e) {
    console.error("Worker initialization failed", e);
    // WHY: no list will come; an install request must not wait for it forever
    keepEarlierDefaultModel(new Set());
  }
}

/** True while a model is being loaded or downloaded for use (between the init request and ready or error) */
export function isLocalAiLoading() {
  return isLocalAiDownloading;
}

/** The model being loaded or downloaded for use; null when none is */
export function loadingEmbeddingModel() {
  return isLocalAiDownloading ? wantedModel : null;
}

/** The model that is ready; null after a failure or once another one was asked for */
export function readyEmbeddingModel() {
  return lastReadyModel;
}

export function isLocalAiReadyState() {
  return Boolean(isLocalAiReady || window.__isLocalAiModelReady);
}

