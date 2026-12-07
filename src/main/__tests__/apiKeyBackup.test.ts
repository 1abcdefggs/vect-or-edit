import { beforeEach, describe, expect, it, vi } from 'vitest';

const files = new Map<string, string>();
const local = new Map<string, string>();
const dialogMock = {
  showSaveDialog: vi.fn(async () => ({ canceled: false, filePath: 'backup.json' })),
  showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ['backup.json'] }))
};

vi.mock('electron', () => ({ dialog: dialogMock }));
vi.mock('../windowManager', () => ({ getMainWindow: () => ({}) }));
vi.mock('../i18n', () => ({ mainT: (key: string) => key }));
vi.mock('../ai/aiServices', () => ({
  API_KEY_PROVIDERS: ['gemini', 'openai', 'claude'],
  isApiKeyProvider: (v: unknown) => v === 'gemini' || v === 'openai' || v === 'claude',
  loadStoredApiKey: vi.fn(async (p: string) => local.get(p)),
  saveApiKey: vi.fn(async (p: string, k: string) => { local.set(p, k); return { success: true }; })
}));
vi.mock('node:fs/promises', () => {
  const api = {
    writeFile: vi.fn(async (f: string, d: string) => { files.set(f, d); }),
    readFile: vi.fn(async (f: string) => files.get(f) ?? Promise.reject(new Error('ENOENT'))),
    stat: vi.fn(async (f: string) => ({ size: (files.get(f) ?? '').length }))
  };
  return { default: api, ...api };
});

const { backupApiKeys, restoreApiKeysPrepare, restoreApiKeysCommit, restoreApiKeysCancel } = await import('../ai/apiKeyBackup');
const PASS = 'a long enough passphrase';

describe('API key backup and restore', () => {
  beforeEach(() => {
    files.clear();
    local.clear();
    restoreApiKeysCancel();
  });

  it('refuses a short passphrase before any dialog', async () => {
    local.set('gemini', 'g');
    dialogMock.showSaveDialog.mockClear();
    expect(await backupApiKeys('short')).toEqual({ success: false, error: 'passphrase-short' });
    expect(dialogMock.showSaveDialog).not.toHaveBeenCalled();
  });

  it('reports no keys when nothing is stored', async () => {
    expect(await backupApiKeys(PASS)).toEqual({ success: false, error: 'no-keys' });
  });

  it('restores into an empty store without asking', async () => {
    local.set('gemini', 'g-key');
    local.set('claude', 'c-key');
    const backup = await backupApiKeys(PASS);
    expect(backup).toMatchObject({ success: true, providers: ['gemini', 'claude'] });
    expect(files.get('backup.json')).not.toContain('g-key');

    local.clear();
    expect(await restoreApiKeysPrepare(PASS)).toEqual({ success: true, providers: ['gemini', 'claude'], existing: [] });
    expect(local.size).toBe(0);
    expect(await restoreApiKeysCommit()).toEqual({ success: true, restored: ['gemini', 'claude'], failed: [] });
    expect(local.get('claude')).toBe('c-key');
  });

  it('lists local keys that would be replaced and keeps them when cancelled', async () => {
    local.set('gemini', 'old');
    await backupApiKeys(PASS);
    expect(await restoreApiKeysPrepare(PASS)).toMatchObject({ existing: ['gemini'] });
    restoreApiKeysCancel();
    expect(await restoreApiKeysCommit()).toEqual({ success: false, error: 'no-pending' });
    expect(local.get('gemini')).toBe('old');
  });

  it('reports a wrong passphrase and holds nothing', async () => {
    local.set('openai', 'o');
    await backupApiKeys(PASS);
    expect(await restoreApiKeysPrepare(`${PASS}x`)).toEqual({ success: false, error: 'decrypt' });
    expect(await restoreApiKeysCommit()).toEqual({ success: false, error: 'no-pending' });
  });

  it('returns canceled when the dialog is closed', async () => {
    local.set('openai', 'o');
    dialogMock.showSaveDialog.mockResolvedValueOnce({ canceled: true, filePath: '' });
    expect(await backupApiKeys(PASS)).toEqual({ success: false, canceled: true });
  });
});
