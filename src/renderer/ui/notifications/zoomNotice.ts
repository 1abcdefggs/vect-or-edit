// The notice shown after the interface scale changes: whether it shows, where, and for how long.
import { showToast } from './toastManager.js';
import { t } from '../../core/i18n.js';
import { readStorage, writeStorage } from '../../core/storage.js';
import { STORAGE_KEYS, DEFAULTS } from '../../core/constants.js';
import { syncSettingsToBackend } from '../settings/settingsState.js';

/** Sent when the stored values change outside the settings page, so its controls can follow */
export const ZOOM_NOTICE_CHANGED_EVENT = 'app:zoomNoticeChanged';

export const ZOOM_NOTICE_SECONDS = ['3', '5', '10', '20'] as const;

export interface ZoomNoticeSettings {
  enabled: 'on' | 'off';
  position: 'top' | 'bottom';
  seconds: (typeof ZOOM_NOTICE_SECONDS)[number];
}

/** Anything unexpected in storage reads as the default */
export function readZoomNoticeSettings(): ZoomNoticeSettings {
  const seconds = readStorage(STORAGE_KEYS.ZOOM_NOTICE_SECONDS);
  return {
    enabled: readStorage(STORAGE_KEYS.ZOOM_NOTICE) === 'off' ? 'off' : DEFAULTS.ZOOM_NOTICE,
    position: readStorage(STORAGE_KEYS.ZOOM_NOTICE_POSITION) === 'bottom' ? 'bottom' : DEFAULTS.ZOOM_NOTICE_POSITION,
    seconds: ZOOM_NOTICE_SECONDS.find((value) => value === seconds) ?? DEFAULTS.ZOOM_NOTICE_SECONDS,
  };
}

export function saveZoomNoticeSetting(key: string, value: string): void {
  writeStorage(key, value);
  void syncSettingsToBackend();
  window.dispatchEvent(new Event(ZOOM_NOTICE_CHANGED_EVENT));
}

/** The open popup already shows the value, and the notice would lie over its scale */
export function shouldShowZoomNotice(notify: boolean, popupOpen: boolean): boolean {
  return notify && !popupOpen && readZoomNoticeSettings().enabled === 'on';
}

export function showZoomNotice(percent: number): void {
  const { position, seconds } = readZoomNoticeSettings();
  showToast(t('toast_zoom', { percent }), 'info', null, {
    notice: 'zoom',
    position,
    durationMs: Number(seconds) * 1000,
    dontShow: {
      label: t('confirm_dont_show_again'),
      onChange: (checked: boolean) => saveZoomNoticeSetting(STORAGE_KEYS.ZOOM_NOTICE, checked ? 'off' : 'on'),
    },
  });
}

export function dismissZoomNotice(): void {
  document.querySelector('#appToast[data-notice="zoom"]')?.remove();
}
