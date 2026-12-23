import { pipeline, env } from '@huggingface/transformers';
import { createModelFileCache, migrateOldCache } from './modelFileCache.js';

// Model files live in the model folder kept by the main process (main/embeddingModelStore.ts), not in the browser cache
// (the page in a plain browser has no main process and keeps the browser cache: see the migrate message).
// The worker reaches them through the page: it posts { type: 'modelStore' } and the page answers with 'modelStoreResult'
let nextStoreCall = 1;
const storeCalls = new Map();
function callModelStore(op, args, transfer = []) {
    return new Promise((resolve, reject) => {
        const callId = nextStoreCall++;
        storeCalls.set(callId, { resolve, reject });
        self.postMessage({ type: 'modelStore', op, args, callId }, transfer);
    });
}

env.allowLocalModels = false;
env.useBrowserCache = false;
env.useCustomCache = true;
// A file that could not be stored is reported once per model, so the page can say the download was not kept
const reportedWriteFailures = new Set();
env.customCache = createModelFileCache(callModelStore, (url) => {
    const model = url.split('/').slice(3, 5).join('/');
    if (reportedWriteFailures.has(model)) return;
    reportedWriteFailures.add(model);
    self.postMessage({ status: 'store-write-failed', model });
});

// Configure WASM SIMD for CPU acceleration without crossOriginIsolated warnings
if (env.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.simd = true;
    env.backends.onnx.wasm.proxy = false;
    // Transformers.js points wasmPaths at cdn.jsdelivr.net when it is unset. Clearing it makes onnxruntime-web
    // load the wasm bundled with the app (new URL(..., import.meta.url), emitted by Vite), so nothing comes from a CDN
    env.backends.onnx.wasm.wasmPaths = undefined;
}

// The page only fetches model files; the search process (main side) makes the vectors.
// WHY q8 on wasm: the int8 files are what the search process loads
async function fetchModelFiles(model, progress_callback) {
    const extractor = await pipeline('feature-extraction', model, {
        progress_callback,
        device: 'wasm',
        quantized: true,
        dtype: 'q8'
    });
    // The session is released at once: nothing runs on it
    await extractor.dispose();
}

// A model is fetched only when the user asks for it
self.addEventListener('message', async (event) => {
    const { type, model, requestId } = event.data;
    if (type === 'modelStoreResult') {
        const { callId, result, error } = event.data;
        const pending = storeCalls.get(callId);
        if (!pending) return;
        storeCalls.delete(callId);
        if (error) pending.reject(new Error(error));
        else pending.resolve(result);
        return;
    }

    if (type === 'migrate') {
        // Once per start, before a model loads: copies the old browser cache into the model folder.
        // Without the main process (the page in a plain browser) there is no model folder: keep the browser cache
        if (event.data.store === false) {
            env.useCustomCache = false;
            env.customCache = null;
            env.useBrowserCache = true;
            self.postMessage({ status: 'migrate-done', found: false, copied: 0, failed: 0, skipped: 0, store: false, requestId });
            return;
        }
        try {
            const result = await migrateOldCache(callModelStore);
            self.postMessage({ status: 'migrate-done', ...result, requestId });
        } catch (err) {
            self.postMessage({ status: 'migrate-done', found: true, copied: 0, failed: 1, skipped: 0, error: err.message, requestId });
        }
        return;
    }

    if (type === 'init') {
        // Explicit trigger for the download of the model that is to be used
        try {
            // WHY 'ready' is held back: it would say the model is in use before the search process has it
            await fetchModelFiles(model, x => { if (x.status !== 'ready') self.postMessage({ ...x, requestId }); });
            self.postMessage({ status: 'downloaded', model, requestId });
        } catch (err) {
            // WHY the model: the page may have asked for another one meanwhile
            self.postMessage({ status: 'error', model, error: err.message, requestId });
        }
        return;
    }

    if (type === 'download') {
        // Fetch model files into the model folder without switching the active model
        try {
            await fetchModelFiles(model, x => self.postMessage({ ...x, status: `download-${x.status}`, model, requestId }));
            self.postMessage({ status: 'download-complete', model, requestId });
        } catch (err) {
            self.postMessage({ status: 'download-error', error: err.message, model, requestId });
        }
    }
});
