/**
 * The Transformers.js custom cache (env.customCache: match and put of the Web Cache API) backed by model files that
 * the main process keeps (main/embeddingModelStore.ts). The worker has no file access, so every step is a call through
 * the page (modelStoreRelay.js): call(op, args, transfer) resolves with the main process's answer.
 * Only cache keys that name a Hugging Face model file are sent (shared/modelFileKey.ts); the main process checks them again.
 * Large files move in parts, so no single message holds a whole model.
 * Without the main process (the page opened in a plain browser) the worker keeps the browser cache instead (worker.js).
 */
import { parseModelFileKey, MODEL_FILE_HOST } from '../../shared/modelFileKey';

/** The CacheStorage cache Transformers.js filled before model files moved to the model folder */
export const OLD_CACHE_NAME = 'transformers-cache';
export const CHUNK_BYTES = 16 * 1024 * 1024;

/**
 * A body that reads the file part by part as Transformers.js consumes it. With Content-Length set, Transformers.js
 * fills one buffer of the file's size, so the worker holds the model once (plus one part), not twice.
 */
function modelFileStream(call, key, size) {
  let offset = 0;
  return new ReadableStream({
    async pull(controller) {
      if (offset >= size) {
        controller.close();
        return;
      }
      const length = Math.min(CHUNK_BYTES, size - offset);
      const part = await call('readChunk', [key, offset, length]);
      if (!part || part.byteLength !== length) {
        controller.error(new Error(`Model file could not be read: ${key}`));
        return;
      }
      offset += length;
      controller.enqueue(part);
    }
  });
}

/** Splits a body (Uint8Array or a ReadableStream) into fresh buffers of CHUNK_BYTES, so each can be transferred */
async function* chunksOf(body) {
  if (body instanceof Uint8Array) {
    for (let offset = 0; offset < body.byteLength; offset += CHUNK_BYTES) {
      yield body.slice(offset, offset + CHUNK_BYTES);
    }
    return;
  }
  const reader = body.getReader();
  let chunk = new Uint8Array(CHUNK_BYTES);
  let filled = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    let used = 0;
    while (used < value.byteLength) {
      const take = Math.min(CHUNK_BYTES - filled, value.byteLength - used);
      chunk.set(value.subarray(used, used + take), filled);
      filled += take;
      used += take;
      if (filled === CHUNK_BYTES) {
        yield chunk;
        chunk = new Uint8Array(CHUNK_BYTES);
        filled = 0;
      }
    }
  }
  if (filled > 0) yield chunk.slice(0, filled);
}

/** Writes one model file. The main process writes a temp file and renames it only when every part arrived. */
export async function writeModelFile(call, key, body) {
  const id = await call('writeBegin', [key]);
  if (!id) return false;
  let ok = false;
  try {
    ok = true;
    for await (const chunk of chunksOf(body)) {
      if (!(await call('writeChunk', [id, chunk], [chunk.buffer]))) {
        ok = false;
        break;
      }
    }
  } catch {
    ok = false;
  }
  // Always ends the write: false removes the temp file (a refused chunk has already removed it)
  const ended = await call('writeEnd', [id, ok]).catch(() => false);
  return ok && ended === true;
}

/**
 * @param {(op: string, args: any[], transfer?: Transferable[]) => Promise<any>} call
 * @param {(url: string) => void} [onWriteFailed] a downloaded file could not be stored; the caller tells the user (the model still loads now)
 */
export function createModelFileCache(call, onWriteFailed = (_url) => {}) {
  return {
    async match(key) {
      // Local-path keys and anything that is not a model file are never sent to the main process
      if (!parseModelFileKey(typeof key === 'string' ? key : key?.url)) return undefined;
      const url = typeof key === 'string' ? key : key.url;
      const size = await call('fileSize', [url]);
      if (typeof size !== 'number') return undefined;
      return new Response(modelFileStream(call, url, size), { headers: { 'Content-Length': String(size) } });
    },
    async put(key, response) {
      const url = typeof key === 'string' ? key : key?.url;
      if (!parseModelFileKey(url) || !response?.body) return;
      if (!(await writeModelFile(call, url, response.body))) {
        // Transformers.js already holds the bytes, so the model still loads now; only the next start downloads again
        console.warn('[Worker] A model file could not be written to the model folder:', url);
        onWriteFailed(url);
      }
    }
  };
}

/**
 * Copies the models of the old browser cache into the model folder (no network), then deletes that cache.
 * The cache is deleted only when every Hugging Face file in it was copied or was already there; a file whose name the
 * model folder does not accept (skipped) keeps the cache, so nothing is lost without notice.
 * @returns {Promise<{ found: boolean, copied: number, failed: number, skipped: number }>}
 */
export async function migrateOldCache(call, cacheStorage = globalThis.caches) {
  if (!cacheStorage || !(await cacheStorage.has(OLD_CACHE_NAME))) return { found: false, copied: 0, failed: 0, skipped: 0 };
  const cache = await cacheStorage.open(OLD_CACHE_NAME);
  let copied = 0;
  let failed = 0;
  let skipped = 0;
  for (const request of await cache.keys()) {
    if (!parseModelFileKey(request.url)) {
      if (request.url.startsWith(MODEL_FILE_HOST)) skipped += 1;
      continue;
    }
    if (typeof (await call('fileSize', [request.url])) === 'number') continue;
    const response = await cache.match(request);
    if (response?.body && await writeModelFile(call, request.url, response.body)) copied += 1;
    else failed += 1;
  }
  if (failed === 0 && skipped === 0) await cacheStorage.delete(OLD_CACHE_NAME);
  return { found: true, copied, failed, skipped };
}
