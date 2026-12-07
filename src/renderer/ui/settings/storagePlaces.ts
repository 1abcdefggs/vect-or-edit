/**
 * Storage places on the settings page. Each [data-storage-places] element lists the keys it shows
 * ("all": the whole tree with removal advice). Only the key goes back to the main process.
 */
import { t } from '../../core/i18n';
import { showToast } from '../notifications/toastManager.js';

interface Place {
  key: string;
  path: string;
  exists: boolean;
  removal: 'free' | 'closed' | 'inApp' | 'key' | null;
  chosenByUser?: boolean;
}

interface PlacesApi {
  listStoragePlaces?: () => Promise<Place[]>;
  openStoragePlace?: (key: string) => Promise<{ success: boolean }>;
  chooseSettingsPlace?: () => Promise<{ success: boolean; canceled?: boolean; error?: string; path?: string }>;
  resetSettingsPlace?: () => Promise<{ success: boolean; error?: string; path?: string }>;
}

/** The tree of layers 1-3: key and depth, in display order */
const TREE: ReadonlyArray<[string, number]> = [
  ['app', 0],
  ['userData', 0], ['config', 1], ['settings', 2], ['secrets', 1], ['notes', 1], ['fonts', 1], ['logs', 1], ['data', 1],
  ['drafts', 1], ['sessions', 1], ['tmp', 1], ['models', 1],
  ['workspace', 0], ['guidelines', 1], ['knowledge', 1],
  ['userModels', 0],
];

/** Places that exist only by a choice of the user: no row while they have no path */
const ONLY_WHEN_SET: ReadonlySet<string> = new Set(['userModels']);

/** What is lost when the place is deleted: key to locale key */
const LOSS_NOTES: Readonly<Record<string, string>> = {
  drafts: 'storage_removal_drafts_note',
  workspace: 'storage_removal_documents_note',
  guidelines: 'storage_removal_files_note',
  knowledge: 'storage_removal_files_note',
  notes: 'storage_removal_notes_note',
  config: 'storage_removal_config_note',
};

/** Why the settings file could not move: main-process error code to locale key */
const SETTINGS_MOVE_ERRORS: Readonly<Record<string, string>> = {
  'outside-workspace': 'storage_settings_refused_outside_workspace',
  'app-data': 'storage_settings_refused_app_data',
  'already-has-settings': 'storage_settings_already_has_settings',
};

const api = (): PlacesApi | undefined => (window as unknown as { engineAPI?: PlacesApi }).engineAPI;

function element(tag: string, className: string, text = ''): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function changeSettingsButton(): HTMLElement {
  const button = element('button', 'settings-btn', t('storage_place_settings_change')) as HTMLButtonElement;
  button.type = 'button';
  button.title = t('tip_storage_place_settings_change');
  button.addEventListener('click', async () => {
    const result: { success: boolean; canceled?: boolean; error?: string; path?: string } | undefined =
      await api()?.chooseSettingsPlace?.().catch(() => ({ success: false }));
    if (!result || result.canceled) return;
    if (result.success) showToast(t('storage_settings_moved', { path: result.path ?? '' }), 'success');
    else showToast(t(SETTINGS_MOVE_ERRORS[result.error ?? ''] ?? 'storage_settings_move_failed'), 'error');
    void renderStoragePlaces();
  });
  return button;
}

function resetSettingsButton(): HTMLElement {
  const button = element('button', 'settings-btn', t('storage_place_settings_reset')) as HTMLButtonElement;
  button.type = 'button';
  button.title = t('tip_storage_place_settings_reset');
  button.addEventListener('click', async () => {
    const result: { success: boolean; error?: string } | undefined =
      await api()?.resetSettingsPlace?.().catch(() => ({ success: false }));
    if (!result) return;
    if (result.success) showToast(t('storage_settings_reset_done'), 'success');
    else showToast(t(SETTINGS_MOVE_ERRORS[result.error ?? ''] ?? 'storage_settings_move_failed'), 'error');
    void renderStoragePlaces();
  });
  return button;
}

function row(place: Place, depth: number, full: boolean): HTMLElement {
  const line = element('div', 'storage-place');
  line.style.setProperty('--storage-depth', String(depth));
  const name = t(`storage_place_${place.key}`);
  const text = element('div', 'storage-place__text');
  text.append(element('div', 'setting-label', name), element('div', 'setting-desc storage-place__path', place.path));
  if (full && place.removal) {
    const advice = t(`storage_removal_${place.removal}`);
    const note = LOSS_NOTES[place.key];
    text.append(element('div', 'setting-desc', note ? `${advice} ${t(note)}` : advice));
  }
  if (!place.exists) text.append(element('div', 'setting-desc', t('storage_place_missing')));
  if (place.key === 'settings') text.append(element('div', 'setting-desc', t('storage_place_settings_hint')));
  const button = element('button', 'settings-btn', t('storage_place_open')) as HTMLButtonElement;
  button.type = 'button';
  button.disabled = !place.exists;
  button.title = t('tip_storage_place_open');
  button.setAttribute('aria-label', `${t('storage_place_open')}: ${name}`);
  button.addEventListener('click', async () => {
    const result = await api()?.openStoragePlace?.(place.key).catch(() => ({ success: false }));
    if (result && !result.success) {
      showToast(t('storage_place_open_failed'), 'error');
      void renderStoragePlaces();
    }
  });
  const buttons: HTMLElement[] = [button];
  if (place.key === 'settings') buttons.push(changeSettingsButton());
  if (place.chosenByUser) buttons.push(resetSettingsButton());
  line.append(text, ...buttons);
  return line;
}

export async function renderStoragePlaces(): Promise<void> {
  const places = await api()?.listStoragePlaces?.().catch(() => undefined);
  if (!places) return;
  document.querySelectorAll<HTMLElement>('[data-storage-places]').forEach((box) => {
    const wanted = box.dataset.storagePlaces ?? '';
    const full = wanted === 'all';
    // 'tree' shows the same layers as 'all' (indented, with open buttons), without the removal advice
    const keys: ReadonlyArray<[string, number]> = full || wanted === 'tree' ? TREE : wanted.split(' ').map((key): [string, number] => [key, 0]);
    box.replaceChildren(...keys.flatMap(([key, depth]) => {
      const place = places.find((p) => p.key === key);
      if (!place || (ONLY_WHEN_SET.has(key) && !place.path)) return [];
      return [row(place, depth, full)];
    }));
  });
}

/** Draws the lists now, each time the settings page opens (folders appear later) and on a language change */
export function initStoragePlaces(): void {
  const modal = document.getElementById('settingsModal');
  if (!modal) return;
  new MutationObserver(() => {
    if (modal.style.display !== 'none') void renderStoragePlaces();
  }).observe(modal, { attributes: true, attributeFilter: ['style'] });
  window.addEventListener('app:saveLocationChanged', () => void renderStoragePlaces());
  window.addEventListener('app:languageChanged', () => void renderStoragePlaces());
  void renderStoragePlaces();
}
