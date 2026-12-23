import { beforeEach, describe, expect, it, vi } from 'vitest';

// The install request of the embedding switch, on a start with and without first-run setup (node environment)
let setupDone: string | null;

vi.mock('../storage.js', () => ({ readStorage: () => setupDone, writeStorage: vi.fn() }));
vi.mock('../startupTree', () => ({ renderStartupTree: vi.fn(), renderSaveLocationTree: vi.fn() }));
vi.mock('../i18n', () => ({ t: (key: string) => key, currentLang: 'en', applyI18n: vi.fn() }));
vi.mock('../constants.js', () => ({ STORAGE_KEYS: { LOCAL_EMBEDDING_MODEL: 'model-key' }, DEFAULTS: { LOCAL_EMBEDDING_MODEL: 'org/model' } }));
vi.mock('../aiStateManager.js', () => ({ aiManager: { setConfigured: vi.fn(), setEmbed: vi.fn() } }));
vi.mock('../apiKeyStore.js', () => ({ saveApiKey: vi.fn() }));
vi.mock('../../assets/icon.png', () => ({ default: '' }));
vi.mock('../../ui/notifications/toastManager.js', () => ({ showToast: vi.fn() }));
vi.mock('../../ui/settings/settingsFacade.js', () => ({}));
vi.mock('../../ui/settings/settingsState.js', () => ({ syncSettingsToBackend: vi.fn() }));
vi.mock('../../ui/settings/saveLocation.js', () => ({}));
vi.mock('../../ui/components/themeCards.js', () => ({}));
vi.mock('../../ui/components/stepTabs.js', () => ({}));
vi.mock('../../ui/components/toggleSwitch.js', () => ({}));
vi.mock('../../ui/components/infoTip.js', () => ({}));
vi.mock('../../ui/layout/topBarRenderer.js', () => ({}));
vi.mock('../../ui/ai/dataRootChoice.js', () => ({}));
vi.mock('../../editor/core/themeLoader.js', () => ({}));
vi.mock('../../editor/editorManager.js', () => ({}));
vi.mock('../../editor/ui/autoSaveManager.js', () => ({}));
vi.mock('../../editor/tabs/tabState.js', () => ({}));
vi.mock('../../search/embeddingModels.js', () => ({
  getDownloadedModelIds: () => new Set(),
  getActiveModelId: () => model.active,
  get modelChoiceSettled() { return model.settled; }
}));
vi.mock('../../search/searchLocalAi.js', () => ({ loadingEmbeddingModel: () => model.loading, readyEmbeddingModel: () => model.ready }));

// What the model modules answer
const model = { active: 'org/model', loading: null as string | null, ready: null as string | null, settled: Promise.resolve() };
let requests: number;
let asked: string[];
const stored = new Map<string, string>();
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const install = () => window.dispatchEvent(new CustomEvent('app:requestEmbedModelInstall'));
const progress = (status: string) => window.dispatchEvent(new CustomEvent('app:aiModelProgress', { detail: { status } }));

beforeEach(() => {
  requests = 0;
  asked = [];
  stored.clear();
  Object.assign(model, { active: 'org/model', loading: null, ready: null, settled: Promise.resolve() });
  const target = new EventTarget();
  target.addEventListener('app:requestLocalAiInit', (e) => { requests++; asked.push((e as CustomEvent).detail.model); });
  vi.stubGlobal('window', target);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: (k: string, v: string) => { stored.set(k, v); } });
  vi.stubGlobal('document', { getElementById: () => null });
  vi.resetModules();
});

describe.each([['setup done', 'true'], ['setup not done', null]])('install request, %s', (_name, done) => {
  it('asks for the model once, after the editor is ready', async () => {
    setupDone = done;
    const startup = await import('../startupManager');
    startup.initStartupFlow();
    startup.initStartupFlow();
    install();
    install();
    await flush();
    expect(requests).toBe(0);
    startup.completeStartup();
    expect(requests).toBe(1);
    install();
    expect(requests).toBe(1);
    // After a failure the next yes tries again
    progress('error');
    install();
    await flush();
    expect(requests).toBe(2);
  });
});

describe('the model an install request takes', () => {
  const start = async () => {
    setupDone = 'true';
    const startup = await import('../startupManager');
    startup.initStartupFlow();
    startup.completeStartup();
  };

  it('keeps a stored choice and waits until the downloaded models are listed', async () => {
    let listed = () => {};
    model.settled = new Promise<void>((resolve) => { listed = resolve; });
    await start();
    install();
    await flush();
    expect(requests).toBe(0);
    model.active = 'org/chosen';
    listed();
    await flush();
    expect(asked).toEqual(['org/chosen']);
    expect(stored.get('model-key')).toBe('org/chosen');
  });

  it('only waits for a model that is already being loaded', async () => {
    model.loading = 'org/model';
    await start();
    install();
    await flush();
    expect(requests).toBe(0);
    const { aiManager } = await import('../aiStateManager.js');
    vi.mocked(aiManager.setEmbed).mockClear();
    progress('ready');
    expect(aiManager.setEmbed).toHaveBeenCalledWith(true, 'config');
  });

  it('turns EMBED on at once when the model became ready while the question was open', async () => {
    model.ready = 'org/model';
    await start();
    const { aiManager } = await import('../aiStateManager.js');
    vi.mocked(aiManager.setEmbed).mockClear();
    install();
    await flush();
    expect(requests).toBe(0);
    expect(aiManager.setEmbed).toHaveBeenCalledWith(true, 'config');
  });

  it('shows the chosen model in the first-run setup, not the default', async () => {
    const note = { style: { display: '' } };
    const shown = { textContent: '', nextElementSibling: note };
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'setupInstallModelId' ? shown : null) });
    model.active = 'org/chosen';
    const { renderModelId } = await import('../../ui/ai/aiSetupController.js');
    renderModelId();
    expect(shown.textContent).toBe('org/chosen');
    expect(note.style.display).toBe('none');
  });
});
