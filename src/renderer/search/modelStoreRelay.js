/**
 * Page side of the model file relay: the embedding worker cannot call the main process, so it posts
 * { type: 'modelStore', op, args, callId } and this passes the call on through the preload API (each IPC channel
 * passes the trusted-frame check in main/ipcSecurity.ts). Only the five operations below are relayed.
 */
const OPERATIONS = {
  fileSize: 'modelFileSize',
  readChunk: 'readModelFileChunk',
  writeBegin: 'beginModelFileWrite',
  writeChunk: 'writeModelFileChunk',
  writeEnd: 'endModelFileWrite'
};

/** True for a message that belongs to the relay (the worker's other listeners skip it) */
export function isModelStoreMessage(data) {
  return data?.type === 'modelStore';
}

export function attachModelStoreRelay(worker, api = () => window.engineAPI) {
  worker.addEventListener('message', async (event) => {
    const data = event.data;
    if (!isModelStoreMessage(data)) return;
    const { op, args, callId } = data;
    const name = Object.hasOwn(OPERATIONS, op) ? OPERATIONS[op] : null;
    const fn = name ? api()?.[name] : null;
    try {
      if (typeof fn !== 'function') throw new Error(`Model store operation unavailable: ${String(op)}`);
      const result = await fn(...(Array.isArray(args) ? args : []));
      const transfer = result instanceof Uint8Array ? [result.buffer] : [];
      worker.postMessage({ type: 'modelStoreResult', callId, result }, transfer);
    } catch (err) {
      worker.postMessage({ type: 'modelStoreResult', callId, error: String(err?.message || err) });
    }
  });
}
