import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/renderer/editor/tabs/tabState.js', () => ({ getActiveTab: () => null }));
vi.mock('../src/renderer/editor/io/tabCommit.js', () => ({ commitTabToFile: vi.fn() }));
vi.mock('../src/renderer/editor/ui/statusBarManager.js', () => ({ markSavedAsUtf8: vi.fn() }));
vi.mock('../src/renderer/ui/settings/settingsState.js', () => ({ syncSettingsToBackend: vi.fn() }));
vi.mock('../src/renderer/ui/notifications/toastManager.js', () => ({ showToast: vi.fn() }));

import { autoSaveState } from '../src/renderer/editor/ui/autoSaveManager.js';

describe('the state the save lamp shows', () => {
  it('is not on for a tab whose restore did not allow writing', () => {
    expect(autoSaveState(true, { filePath: 'a.md' })).toBe('on');
    expect(autoSaveState(true, { filePath: 'a.md', noAutoSave: true })).toBe('blocked');
    expect(autoSaveState(true, { filePath: null, noAutoSave: true })).toBe('pending');
    expect(autoSaveState(false, { filePath: 'a.md' })).toBe('off');
  });
});
