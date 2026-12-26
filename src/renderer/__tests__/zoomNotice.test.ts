import { describe, it, expect, vi, beforeEach } from 'vitest';

const showToast = vi.fn();
const syncSettingsToBackend = vi.fn();
vi.mock('../ui/notifications/toastManager', () => ({ showToast: (...args: unknown[]) => showToast(...args) }));
vi.mock('../ui/settings/settingsState', () => ({ syncSettingsToBackend: () => syncSettingsToBackend() }));
vi.mock('../core/i18n', () => ({ t: (key: string) => key }));

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v)
});
vi.stubGlobal('window', new EventTarget());

const { readZoomNoticeSettings, shouldShowZoomNotice, showZoomNotice } = await import('../ui/notifications/zoomNotice');
const { STORAGE_KEYS } = await import('../core/constants');

describe('interface scale notice', () => {
  beforeEach(() => {
    store.clear();
    showToast.mockReset();
    syncSettingsToBackend.mockReset();
  });

  it('defaults to on, at the top, for 10 seconds, also for broken values', () => {
    const defaults = { enabled: 'on', position: 'top', seconds: '10' };
    expect(readZoomNoticeSettings()).toEqual(defaults);
    store.set(STORAGE_KEYS.ZOOM_NOTICE, 'x');
    store.set(STORAGE_KEYS.ZOOM_NOTICE_POSITION, 'x');
    store.set(STORAGE_KEYS.ZOOM_NOTICE_SECONDS, '7');
    expect(readZoomNoticeSettings()).toEqual(defaults);
  });

  it('is shown only for a notifying change, with the popup closed and the switch on', () => {
    expect(shouldShowZoomNotice(true, false)).toBe(true);
    expect(shouldShowZoomNotice(false, false)).toBe(false);
    expect(shouldShowZoomNotice(true, true)).toBe(false);
    store.set(STORAGE_KEYS.ZOOM_NOTICE, 'off');
    expect(shouldShowZoomNotice(true, false)).toBe(false);
  });

  it('passes the stored place and time, and its checkbox turns only this notice off', () => {
    store.set(STORAGE_KEYS.ZOOM_NOTICE_POSITION, 'bottom');
    store.set(STORAGE_KEYS.ZOOM_NOTICE_SECONDS, '5');
    showZoomNotice(120);
    const options = showToast.mock.calls[0][3];
    expect(options).toMatchObject({ notice: 'zoom', position: 'bottom', durationMs: 5000 });
    options.dontShow.onChange(true);
    expect(store.get(STORAGE_KEYS.ZOOM_NOTICE)).toBe('off');
    expect(syncSettingsToBackend).toHaveBeenCalled();
  });
});
