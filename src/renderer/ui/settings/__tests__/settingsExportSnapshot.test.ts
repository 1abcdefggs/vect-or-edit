import { describe, it, expect, beforeEach, vi } from 'vitest';
import { applyImportedSnapshot, buildExportSnapshot, isTransferableSettingKey } from '../settingsState.js';
import { STORAGE_KEYS } from '../../../core/constants.js';
import { SECRET_STORAGE_KEYS } from '../../../core/apiKeyStore.js';

describe('settings export snapshot', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      get length() { return data.size; },
      key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, String(v)); },
      removeItem: (k: string) => { data.delete(k); },
      clear: () => data.clear()
    });
  });

  it('leaves out API keys, per-installation state and drafts', () => {
    expect(isTransferableSettingKey(SECRET_STORAGE_KEYS[0])).toBe(false);
    expect(isTransferableSettingKey(STORAGE_KEYS.AI_SETUP_COMPLETED)).toBe(false);
    expect(isTransferableSettingKey(STORAGE_KEYS.DRAFT_MODE)).toBe(false);
    expect(isTransferableSettingKey('autosave_doc1')).toBe(false);
    expect(isTransferableSettingKey('vect_settings_v3')).toBe(true);
  });

  it('leaves out values that are absolute paths on this PC', () => {
    localStorage.setItem('some_zoom', '1.2');
    localStorage.setItem('some_win_path', 'C:\\Users\\me\\docs');
    localStorage.setItem('some_posix_path', '/home/me/docs');
    localStorage.setItem('autosave_x', 'draft');
    expect(buildExportSnapshot()).toEqual({ some_zoom: '1.2' });
  });

  it('writes imported values, keeps the others and skips keys that must not travel', () => {
    localStorage.setItem('keep_me', 'a');
    localStorage.setItem('some_zoom', '1.0');
    const written = applyImportedSnapshot({ some_zoom: '1.5', autosave_x: 'draft', [STORAGE_KEYS.AI_SETUP_COMPLETED]: 'true' });
    expect(written).toBe(1);
    expect(localStorage.getItem('some_zoom')).toBe('1.5');
    expect(localStorage.getItem('keep_me')).toBe('a');
    expect(localStorage.getItem('autosave_x')).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.AI_SETUP_COMPLETED)).toBeNull();
  });
});
