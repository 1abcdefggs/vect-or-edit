// The settings page rows of the interface scale notice.
import { STORAGE_KEYS } from '../../core/constants.js';
import { readZoomNoticeSettings, saveZoomNoticeSetting, ZOOM_NOTICE_CHANGED_EVENT } from '../notifications/zoomNotice.js';
import { setSettingRowLocked } from './settingsLocks.js';

const CONTROLS = [
  ['modalZoomNoticeSelect', 'enabled', STORAGE_KEYS.ZOOM_NOTICE],
  ['modalZoomNoticePositionSelect', 'position', STORAGE_KEYS.ZOOM_NOTICE_POSITION],
  ['modalZoomNoticeSecondsSelect', 'seconds', STORAGE_KEYS.ZOOM_NOTICE_SECONDS]
];

function refresh() {
  const settings = readZoomNoticeSettings();
  for (const [id, name] of CONTROLS) {
    const select = document.getElementById(id);
    if (select) select.value = settings[name];
  }
  const off = settings.enabled === 'off';
  setSettingRowLocked('modalZoomNoticePositionSelect', off);
  setSettingRowLocked('modalZoomNoticeSecondsSelect', off);
  const reason = document.getElementById('zoomNoticeOffReason');
  if (reason) reason.hidden = !off;
}

export function initZoomNoticeSettings() {
  for (const [id, , key] of CONTROLS) {
    const select = document.getElementById(id);
    select?.addEventListener('change', () => saveZoomNoticeSetting(key, select.value));
  }
  // The notice's own checkbox changes the switch from outside this page
  window.addEventListener(ZOOM_NOTICE_CHANGED_EVENT, refresh);
  refresh();
}
