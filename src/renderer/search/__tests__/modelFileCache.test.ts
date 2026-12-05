import { describe, it, expect } from 'vitest';
import { createModelFileCache, migrateOldCache, writeModelFile, CHUNK_BYTES, OLD_CACHE_NAME } from '../modelFileCache.js';
import { attachModelStoreRelay } from '../modelStoreRelay.js';

const KEY = 'https://huggingface.co/Xenova/m/resolve/main/onnx/model_quantized.onnx';

/** An in-memory stand-in for the main process side of the relay */
function fakeStore() {
  const files = new Map<string, Uint8Array>();
  const writes = new Map<string, { key: string; parts: Uint8Array[] }>();
  const calls: string[] = [];
  let seq = 0;
  const call = async (op: string, args: any[]) => {
    calls.push(op);
    switch (op) {
      case 'fileSize': return files.get(args[0])?.byteLength ?? null;
      case 'readChunk': return files.get(args[0])?.slice(args[1], args[1] + args[2]) ?? null;
      case 'writeBegin': { const id = `w${++seq}`; writes.set(id, { key: args[0], parts: [] }); return id; }
      case 'writeChunk': writes.get(args[0])!.parts.push(args[1]); return true;
      case 'writeEnd': {
        const w = writes.get(args[0])!;
        writes.delete(args[0]);
        if (!args[1]) return false;
        const total = w.parts.reduce((n, p) => n + p.byteLength, 0);
        const out = new Uint8Array(total);
        let at = 0;
        for (const p of w.parts) { out.set(p, at); at += p.byteLength; }
        files.set(w.key, out);
        return true;
      }
      default: throw new Error(op);
    }
  };
  return { files, writes, calls, call };
}

describe('createModelFileCache', () => {
  it('does not ask the main process about keys that are not model files', async () => {
    const store = fakeStore();
    const cache = createModelFileCache(store.call);
    expect(await cache.match('/models/Xenova/m/config.json')).toBeUndefined();
    await cache.put('/models/Xenova/m/config.json', new Response('x'));
    expect(store.calls).toEqual([]);
  });

  it('stores a response and reads it back in parts, larger than one part', async () => {
    const store = fakeStore();
    const cache = createModelFileCache(store.call);
    const bytes = new Uint8Array(CHUNK_BYTES + 10);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
    expect(await cache.match(KEY)).toBeUndefined();
    await cache.put(KEY, new Response(bytes as BodyInit));
    // Buffer.compare keeps a failure readable (a diff of 16 MB arrays would not be)
    const same = (a: Uint8Array | undefined) => a !== undefined && Buffer.compare(Buffer.from(a), Buffer.from(bytes)) === 0;
    expect(store.files.get(KEY)?.byteLength).toBe(bytes.byteLength);
    expect(same(store.files.get(KEY))).toBe(true);
    const hit = await cache.match(KEY);
    expect(hit?.headers.get('Content-Length')).toBe(String(bytes.byteLength));
    expect(same(new Uint8Array(await hit!.arrayBuffer()))).toBe(true);
    expect(store.calls.filter((c) => c === 'readChunk')).toHaveLength(2);
  });

  it('ends a write as failed when a part is refused', async () => {
    const store = fakeStore();
    const call = async (op: string, args: any[]) => (op === 'writeChunk' ? false : store.call(op, args));
    expect(await writeModelFile(call, KEY, new Uint8Array([1, 2]))).toBe(false);
    expect(store.files.has(KEY)).toBe(false);
    expect(store.writes.size).toBe(0);
  });
});

describe('migrateOldCache', () => {
  function fakeCaches(entries: Record<string, Uint8Array>) {
    let present = true;
    const cache = {
      keys: async () => Object.keys(entries).map((url) => new Request(url)),
      match: async (req: Request) => (entries[req.url] ? new Response(entries[req.url] as BodyInit) : undefined)
    };
    return {
      keys: async () => [OLD_CACHE_NAME],
      match: async () => undefined,
      has: async (name: string) => present && name === OLD_CACHE_NAME,
      open: async () => cache,
      delete: async () => { present = false; return true; },
      get present() { return present; }
    } as unknown as CacheStorage & { present: boolean };
  }

  it('copies model files without network and deletes the old cache', async () => {
    const store = fakeStore();
    const caches = fakeCaches({ [KEY]: new Uint8Array([7, 8]), 'https://example.com/other': new Uint8Array([1]) });
    expect(await migrateOldCache(store.call, caches)).toEqual({ found: true, copied: 1, failed: 0, skipped: 0 });
    expect(store.files.get(KEY)).toEqual(new Uint8Array([7, 8]));
    expect(caches.present).toBe(false);
  });

  it('keeps the old cache when a file could not be copied', async () => {
    const store = fakeStore();
    const call = async (op: string, args: any[]) => (op === 'writeBegin' ? null : store.call(op, args));
    const caches = fakeCaches({ [KEY]: new Uint8Array([7]) });
    expect(await migrateOldCache(call, caches)).toEqual({ found: true, copied: 0, failed: 1, skipped: 0 });
    expect(caches.present).toBe(true);
  });

  it('keeps the old cache when a Hugging Face file has a name the model folder refuses', async () => {
    const store = fakeStore();
    const caches = fakeCaches({ [KEY]: new Uint8Array([7]), 'https://huggingface.co/aux/m/resolve/main/config.json': new Uint8Array([1]) });
    expect(await migrateOldCache(store.call, caches)).toEqual({ found: true, copied: 1, failed: 0, skipped: 1 });
    expect(caches.present).toBe(true);
  });

  it('reports a file that could not be stored', async () => {
    const store = fakeStore();
    const failed: string[] = [];
    const call = async (op: string, args: any[]) => (op === 'writeBegin' ? null : store.call(op, args));
    await createModelFileCache(call, (url: string) => failed.push(url)).put(KEY, new Response(new Uint8Array([1]) as BodyInit));
    expect(failed).toEqual([KEY]);
  });

  it('does nothing without an old cache', async () => {
    const store = fakeStore();
    expect(await migrateOldCache(store.call, undefined)).toEqual({ found: false, copied: 0, failed: 0, skipped: 0 });
  });
});

describe('attachModelStoreRelay', () => {
  function fakeWorker() {
    const listeners: Array<(e: { data: any }) => void> = [];
    const posted: any[] = [];
    return {
      posted,
      addEventListener: (_: string, fn: (e: { data: any }) => void) => listeners.push(fn),
      postMessage: (data: any) => posted.push(data),
      emit: async (data: any) => { for (const fn of listeners) await fn({ data }); }
    };
  }

  it('relays the five operations only', async () => {
    const worker = fakeWorker();
    const api = { modelFileSize: async (k: string) => k.length, listEmbeddingModelFiles: async () => ['x'] };
    attachModelStoreRelay(worker as any, () => api as any);
    await worker.emit({ type: 'modelStore', op: 'fileSize', args: ['abc'], callId: 1 });
    await worker.emit({ type: 'modelStore', op: 'listEmbeddingModelFiles', args: [], callId: 2 });
    await worker.emit({ type: 'modelStore', op: 'constructor', args: [], callId: 3 });
    await worker.emit({ type: 'other', callId: 4 });
    expect(worker.posted).toEqual([
      { type: 'modelStoreResult', callId: 1, result: 3 },
      { type: 'modelStoreResult', callId: 2, error: 'Model store operation unavailable: listEmbeddingModelFiles' },
      { type: 'modelStoreResult', callId: 3, error: 'Model store operation unavailable: constructor' }
    ]);
  });
});
