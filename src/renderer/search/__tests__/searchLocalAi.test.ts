import { beforeEach, describe, expect, it, vi } from 'vitest';

// The page side of the model: what the worker's replies and the requests for a model do (node environment, fake worker)
const led = vi.hoisted(() => vi.fn());
const listed = vi.hoisted(() => ({ ids: new Set<string>() }));
vi.mock('../../core/i18n.js', () => ({ i18n: {}, t: (key: string) => key, tLog: (key: string) => key }));
vi.mock('../../core/statusManager.js', () => ({ setLedStatus: led, led: (key: string) => key }));
vi.mock('../embeddingModels.js', () => ({
  markModelDownloaded: async () => {},
  getActiveModelId: () => 'org/a',
  refreshDownloadedModelIds: async () => listed.ids,
  keepEarlierDefaultModel: () => {},
  hasModelStore: () => true
}));
vi.mock('../modelStoreRelay.js', () => ({ attachModelStoreRelay: () => {}, isModelStoreMessage: () => false }));
vi.mock('../../ui/notifications/toastManager.js', () => ({ showToast: () => {} }));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const store = new Map<string, string>();
let posted: Array<{ type: string; model?: string }>;
let reply: (data: Record<string, unknown>) => Promise<unknown>;
let ask: (model: string) => Promise<unknown>;
let ready: string[];
// What the search process answers for each model
let states: Record<string, string>;

beforeEach(async () => {
  posted = [];
  ready = [];
  states = {};
  store.clear();
  led.mockClear();
  vi.resetModules();
  const target = Object.assign(new EventTarget(), {
    engineAPI: { setEmbeddingModel: async (model: string) => ({ model: states[model] ?? 'ready' }) }
  });
  target.addEventListener('app:aiModelProgress', (e) => {
    const { status, model } = (e as CustomEvent).detail;
    if (status === 'ready') ready.push(model);
  });
  vi.stubGlobal('window', target);
  vi.stubGlobal('document', { getElementById: () => null });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); }
  });
  let listener: (e: { data: unknown }) => void = () => {};
  vi.stubGlobal('Worker', class {
    addEventListener(_type: string, l: typeof listener) { listener = l; }
    postMessage(message: { type: string; model?: string }) { posted.push(message); }
  });
  const { initLocalAiWorker } = await import('../searchLocalAi.js');
  initLocalAiWorker();
  reply = async (data) => { listener({ data }); await flush(); };
  ask = async (model) => { target.dispatchEvent(new CustomEvent('app:requestLocalAiInit', { detail: { model } })); await flush(); };
  await reply({ status: 'migrate-done', store: true });
});

describe('the embedding model on the page', () => {
  it('loads the model chosen meanwhile when the download of the earlier one fails', async () => {
    states = { 'org/a': 'not-downloaded' };
    await ask('org/a');
    await ask('org/b');
    await reply({ status: 'error', model: 'org/a', error: 'offline' });
    expect(ready).toEqual(['org/b']);
    expect(led).not.toHaveBeenCalledWith('ai', 'error', expect.anything());
  });

  it('shows the earlier model as ready again after another one failed', async () => {
    states = { 'org/b': 'failed' };
    await ask('org/a');
    await ask('org/b');
    await ask('org/a');
    expect(ready).toEqual(['org/a', 'org/a']);
    expect(led).toHaveBeenLastCalledWith('ai', true, 'led_ai_ready');
  });

  it('shows the earlier model as ready again when it was asked for during a download', async () => {
    states = { 'org/b': 'not-downloaded' };
    await ask('org/a');
    await ask('org/b');
    await ask('org/a');
    await reply({ status: 'downloaded', model: 'org/b' });
    expect(ready).toEqual(['org/a', 'org/a']);
  });

  it('stores the model that became ready when nothing is stored, and keeps a stored one', async () => {
    await ask('org/a');
    expect(store.get('vect_local_embedding_model')).toBe('org/a');
    await ask('org/b');
    expect(store.get('vect_local_embedding_model')).toBe('org/a');
  });
});
