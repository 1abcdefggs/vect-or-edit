import { pipeline, env } from '@huggingface/transformers';
import { getEmbeddingModel } from './embeddingModels.js';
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

class PipelineSingleton {
    static task = 'feature-extraction';
    static model = 'Xenova/multilingual-e5-small';
    static instance = null;
    static activeDevice = 'CPU (WebAssembly SIMD)';

    static async getInstance(modelName = null, progress_callback = null) {
        const targetModel = modelName || this.model;
        if (this.instance === null || this.model !== targetModel) {
            this.model = targetModel;
            this.instance = null; // Reset existing pipeline for new model
            // Use ultra-fast, robust, low-memory Int8 quantized WASM SIMD
            this.instance = await pipeline(this.task, this.model, { 
                progress_callback,
                device: 'wasm',
                quantized: true,
                dtype: 'q8'
            });
            this.activeDevice = 'CPU (WebAssembly SIMD)';
            console.log(`[Worker] Running ${this.model} on CPU (WebAssembly SIMD, int8 quantized)`);
            self.postMessage({ status: 'ready', model: this.model, device: this.activeDevice });
        }
        return this.instance;
    }
}

// Model will only be initialized when explicitly requested by the user
self.addEventListener('message', async (event) => {
    const { text, type, model, requestId, kind } = event.data;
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
        // Explicit trigger for model download / initialization
        try {
            await PipelineSingleton.getInstance(model, x => self.postMessage({ ...x, requestId }));
        } catch (err) {
            self.postMessage({ status: 'error', error: err.message, requestId });
        }
        return;
    }

    if (type === 'download') {
        // Fetch model files into the model folder without switching the active model.
        // The pipeline is dropped right after loading, so the singleton keeps its current model.
        try {
            await pipeline('feature-extraction', model, {
                progress_callback: x => self.postMessage({ ...x, status: `download-${x.status}`, model, requestId }),
                device: 'wasm',
                quantized: true,
                dtype: 'q8'
            });
            self.postMessage({ status: 'download-complete', model, requestId });
        } catch (err) {
            self.postMessage({ status: 'download-error', error: err.message, model, requestId });
        }
        return;
    }

    // Guard: Prevent auto-downloading model when computing embeddings if model has not been initialized yet
    if (!PipelineSingleton.instance) {
        self.postMessage({
            status: 'error',
            requestId,
            error: 'AI Model is not initialized. Please configure or download the model from settings first.'
        });
        return;
    }
    
    try {
        let extractor = await PipelineSingleton.getInstance(model, x => {
            self.postMessage({ ...x, requestId });
        });

        // Prefixes come from the model catalog (mirrors registry/facets.json): a search text is a query, a stored entry is a passage
        const modelInfo = getEmbeddingModel(PipelineSingleton.model);
        const prefix = kind === 'passage' ? modelInfo?.passagePrefix : modelInfo?.queryPrefix;
        const formattedText = `${prefix ?? ''}${text}`;

        let output = await extractor(formattedText, { pooling: 'mean', normalize: true });

        self.postMessage({
            status: 'complete',
            requestId,
            model: PipelineSingleton.model,
            vector: Array.from(output.data)
        });
    } catch (err) {
        self.postMessage({
            status: 'error',
            requestId,
            error: err.message
        });
    }
});

