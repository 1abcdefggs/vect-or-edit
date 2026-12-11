/**
 * Storage places on the settings page. Each [data-storage-places] element lists the keys it shows
 * ("tree": the Map tab). Only the key goes back to the main process.
 */
import { t } from '../../core/i18n';
import { showToast } from '../notifications/toastManager.js';
import { buildPathTree, type TreeNode } from './pathTree';
import { allDecorationsOff, setDecorationsOff } from './mapDecorations';

interface Place {
  key: string;
  path: string;
  exists: boolean;
  driveMissing?: boolean;
  removal: 'free' | 'closed' | 'inApp' | 'key' | null;
  isFile?: boolean;
  chosenByUser?: boolean;
}

/** Icon for a file place in the map, by its place key (not its extension); any other file gets the plain document icon */
const FILE_ICONS: Readonly<Record<string, string>> = { app: 'terminal', settings: 'settings', notes: 'edit_note' };

interface PlacesApi {
  listStoragePlaces?: () => Promise<Place[]>;
  openStoragePlace?: (key: string) => Promise<{ success: boolean }>;
  chooseSettingsPlace?: () => Promise<{ success: boolean; canceled?: boolean; error?: string; path?: string }>;
  resetSettingsPlace?: () => Promise<{ success: boolean; error?: string; path?: string }>;
}

/** The tree of layers 1-3: key and depth, in display order */
const TREE: ReadonlyArray<[string, number]> = [
  ['installParent', 0], ['installDir', 1], ['app', 2],
  ['userData', 0], ['config', 1], ['settings', 2], ['secrets', 1], ['notes', 1], ['fonts', 1], ['logs', 1], ['data', 1],
  ['drafts', 1], ['sessions', 1], ['tmp', 1], ['models', 1],
  ['workspace', 0], ['guidelines', 1], ['knowledge', 1],
  ['userModels', 0],
];

/** A place whose row links to a setting: the settings tab, the card heading key and the control to bring into view */
const SETTING_LINKS: Readonly<Record<string, { tab: string; card: string; focus: string; labelKey: string; tipKey: string }>> = {
  fonts: { tab: 'tabEditor', card: 'grp_editor_text', focus: 'modalFontFamilySelect', labelKey: 'storage_place_fonts_setting', tipKey: 'tip_storage_place_fonts_setting' },
};

/** Places that exist only by a choice of the user: no row while they have no path */
const ONLY_WHEN_SET: ReadonlySet<string> = new Set(['userModels']);

/** What is lost when the place is deleted: key to locale key (shown in the row's tooltip) */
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

/** Map: a link-style control that follows a row's name */
const INLINE_LINK_CLASS = 'storage-place__link storage-place__link--inline';

function changeSettingsButton(): HTMLElement {
  const button = element('button', INLINE_LINK_CLASS, t('storage_place_settings_change')) as HTMLButtonElement;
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

/** The map's icon: a folder (open while its branch is listed), or a file icon by place key */
function treeIcon(place: Place, open: boolean): HTMLElement {
  const glyph = place.isFile ? (FILE_ICONS[place.key] ?? 'description') : open ? 'folder_open' : 'folder';
  // A place the app uses by name is filled; the folders on the way (segmentRow) stay outlined
  const icon = element('span', 'material-symbols-outlined storage-place__icon is-filled', glyph);
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

/** The map's directory name: the last segment of the path (the row's tooltip holds the full path) */
function treeDirName(fullPath: string): HTMLElement {
  const cut = Math.max(fullPath.lastIndexOf('\\'), fullPath.lastIndexOf('/')) + 1;
  return element('span', 'storage-place__dir', fullPath.slice(cut));
}

/** Folded state of the map's branches, by node key; kept while the page is open (both map boxes share it) */
const collapsedNodes = new Set<string>();
/** The last list from the main process, so a fold or unfold redraws without a new request */
let lastPlaces: Place[] = [];

/** The fold button of a branch; a row without children gets an empty space of the same width, so the names line up */
function foldControl(key: string, hasChildren: boolean): HTMLElement {
  if (!hasChildren) {
    const spacer = element('span', 'storage-place__toggle is-spacer');
    spacer.setAttribute('aria-hidden', 'true');
    return spacer;
  }
  const collapsed = collapsedNodes.has(key);
  const button = element('button', 'storage-place__toggle') as HTMLButtonElement;
  button.type = 'button';
  const icon = element('span', 'material-symbols-outlined', 'expand_more');
  icon.setAttribute('aria-hidden', 'true');
  button.append(icon);
  button.setAttribute('aria-expanded', String(!collapsed));
  const label = t(collapsed ? 'storage_tree_expand' : 'storage_tree_collapse');
  button.title = label;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', () => {
    if (collapsedNodes.has(key)) collapsedNodes.delete(key);
    else collapsedNodes.add(key);
    drawStoragePlaces();
  });
  return button;
}

/** Marks a map row as a tree item: level, expanded state and key, for screen readers and the arrow keys */
function markTreeItem(item: HTMLElement, depth: number, key: string, hasChildren: boolean): void {
  item.setAttribute('role', 'treeitem');
  item.setAttribute('aria-level', String(depth + 1));
  if (hasChildren) item.setAttribute('aria-expanded', String(!collapsedNodes.has(key)));
  item.dataset.nodeKey = key;
  item.dataset.hasChildren = String(hasChildren);
  item.tabIndex = -1;
  // The arrow keys replace the fold button in the tab order; the mouse still clicks it
  item.querySelector('.storage-place__toggle')?.setAttribute('tabindex', '-1');
}

const TREE_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];

/** Arrow keys on the map: Up and Down move between rows, Left folds (or goes to the parent), Right unfolds (or goes in) */
function onTreeKey(event: KeyboardEvent): void {
  const area = event.currentTarget as HTMLElement;
  const current = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
  if (!current || !TREE_KEYS.includes(event.key)) return;
  const items = Array.from(area.querySelectorAll<HTMLElement>('[role="treeitem"]'));
  const index = items.indexOf(current);
  const level = Number(current.getAttribute('aria-level'));
  const key = current.dataset.nodeKey ?? '';
  const branch = current.dataset.hasChildren === 'true';
  let target: HTMLElement | undefined;
  switch (event.key) {
    case 'ArrowDown': target = items[index + 1]; break;
    case 'ArrowUp': target = items[index - 1]; break;
    case 'Home': target = items[0]; break;
    case 'End': target = items[items.length - 1]; break;
    case 'ArrowRight':
      if (branch && collapsedNodes.has(key)) { event.preventDefault(); toggleNode(key); return; }
      if (branch) target = items[index + 1];
      break;
    case 'ArrowLeft':
      if (branch && !collapsedNodes.has(key)) { event.preventDefault(); toggleNode(key); return; }
      for (let i = index - 1; i >= 0; i -= 1) {
        if (Number(items[i].getAttribute('aria-level')) < level) { target = items[i]; break; }
      }
      break;
  }
  event.preventDefault();
  if (target) focusTreeItem(area, target);
}

/** The map's tree row with this node key */
function treeItemByKey(key: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.storage-places--tree [role="treeitem"][data-node-key="${CSS.escape(key)}"]`);
}

/** Moves the one tab stop of the map to this row and focuses it */
function focusTreeItem(area: HTMLElement, item: HTMLElement): void {
  area.querySelectorAll<HTMLElement>('[role="treeitem"]').forEach((el) => { el.tabIndex = el === item ? 0 : -1; });
  item.focus();
}

/** Folds or unfolds a branch from the keyboard, then puts the focus back on the same row */
function toggleNode(key: string): void {
  if (collapsedNodes.has(key)) collapsedNodes.delete(key);
  else collapsedNodes.add(key);
  drawStoragePlaces();
  const again = treeItemByKey(key);
  if (again?.parentElement) focusTreeItem(again.parentElement, again);
}

/** A folder on the way to the places: a plain row with a folder icon, no action */
function segmentRow(node: TreeNode<Place>, depth: number, fold: HTMLElement, open: boolean, tip = ''): HTMLElement {
  const line = element('div', 'storage-place storage-place--segment');
  if (tip) line.title = tip;
  line.style.setProperty('--storage-depth', String(depth));
  line.dataset.depth = String(depth);
  const icon = element('span', 'material-symbols-outlined storage-place__icon', open ? 'folder_open' : 'folder');
  icon.setAttribute('aria-hidden', 'true');
  const lead = element('div', 'storage-place__lead');
  lead.append(fold, icon);
  line.append(lead, element('div', 'storage-place__text', node.segment));
  return line;
}

/** A control that opens the settings tab and card of a place's setting; a link after the name in the map */
function settingLinkButton(link: { tab: string; card: string; focus: string; labelKey: string; tipKey: string }): HTMLElement {
  const button = element('button', INLINE_LINK_CLASS, t(link.labelKey)) as HTMLButtonElement;
  button.type = 'button';
  button.title = t(link.tipKey);
  button.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('app:openSettings', { detail: { tab: link.tab, card: link.card, focus: link.focus } }));
  });
  return button;
}

function row(place: Place, depth: number, withIcon: boolean, fold: HTMLElement | null = null, open = false): HTMLElement {
  const line = element('div', 'storage-place');
  line.style.setProperty('--storage-depth', String(depth));
  line.dataset.depth = String(depth);
  const name = t(`storage_place_${place.key}`);
  // Map: one line per item (icon, label, path, actions); the notes below are for the per-feature lists only
  const label = element('div', 'setting-label', name);
  const pathLine = element('div', 'setting-desc storage-place__path', place.path);
  const text = element('div', 'storage-place__text');
  if (!withIcon) text.append(label, pathLine);
  // The map shows the missing note after the description; the per-feature lists show it under the path
  const missingText = t(place.driveMissing ? 'storage_place_drive_missing' : place.isFile ? 'storage_place_file_missing' : 'storage_place_folder_missing');
  const missing = place.exists ? null : withIcon
    ? element('span', 'storage-place__missing', missingText)
    : element('div', 'setting-desc', missingText);
  if (missing && !withIcon) text.append(missing);
  // Map: the name itself is the open link; the per-feature lists keep an Open button
  const button = element('button', withIcon ? 'storage-place__link' : 'settings-btn', withIcon ? name : t('storage_place_open')) as HTMLButtonElement;
  button.type = 'button';
  // Map: aria-disabled keeps hover events, so the row's tooltip still shows on a missing place; the per-feature lists disable their button
  if (withIcon) button.setAttribute('aria-disabled', String(!place.exists));
  else {
    button.disabled = !place.exists;
    button.title = t('tip_storage_place_open');
  }
  button.setAttribute('aria-label', `${t('storage_place_open')}: ${name}`);
  button.addEventListener('click', async () => {
    if (withIcon && !place.exists) return;
    const result = await api()?.openStoragePlace?.(place.key).catch(() => ({ success: false }));
    if (result && !result.success) {
      showToast(t('storage_place_open_failed'), 'error');
      void renderStoragePlaces();
    }
  });
  // Map: the link ends with an open icon (hidden with the other link decorations)
  if (withIcon) {
    const openIcon = element('span', 'material-symbols-outlined storage-place__open-icon', 'open_in_new');
    openIcon.setAttribute('aria-hidden', 'true');
    button.append(openIcon);
  }
  const buttons: HTMLElement[] = withIcon ? [] : [button];
  // Map: the change link follows the name (see nameRow)
  if (place.chosenByUser) buttons.push(resetSettingsButton());
  if (withIcon) {
    const actions = element('div', 'storage-place__actions');
    actions.append(...buttons);
    // The lead holds the fold button and the icon; it is indented by depth
    const lead = element('div', 'storage-place__lead');
    lead.append(fold ?? foldControl('', false), treeIcon(place, open));
    // Map row: icon, directory name, then the description (the link); the full path is in the name's tooltip
    const nameRow = element('div', 'storage-place__text');
    nameRow.append(treeDirName(place.path), button);
    if (place.key === 'settings') nameRow.append(changeSettingsButton());
    const link = SETTING_LINKS[place.key];
    if (link) nameRow.append(settingLinkButton(link));
    if (missing) nameRow.append(missing);
    // One tooltip per row: what the place is, then where it is (open advice only while it exists)
    const where = place.exists ? t('storage_place_open_path', { path: place.path }) : place.path;
    const about = t(`storage_place_desc_${place.key}`);
    // Third line: how to remove the place, and what is lost when it is removed
    const advice = place.removal ? t(`storage_removal_${place.removal}`) : '';
    const lossKey = LOSS_NOTES[place.key];
    const removal = advice ? (lossKey ? `${advice} ${t(lossKey)}` : advice) : '';
    nameRow.title = [about === `storage_place_desc_${place.key}` ? '' : about, where, removal].filter(Boolean).join('\n');
    line.append(lead, nameRow, actions);
  } else {
    line.append(text, ...buttons);
  }
  return line;
}

export async function renderStoragePlaces(): Promise<void> {
  const places = await api()?.listStoragePlaces?.().catch(() => undefined);
  if (!places) return;
  lastPlaces = places;
  drawStoragePlaces();
}

/** Draws every list from the last loaded places (no request) */
function drawStoragePlaces(): void {
  const places = lastPlaces;
  document.querySelectorAll<HTMLElement>('[data-storage-places]').forEach((box) => {
    const wanted = box.dataset.storagePlaces ?? '';
    // 'tree' is the map tab (the layers of TREE, folded branches); the other lists stay plain rows
    const tree = wanted === 'tree';
    const keys: ReadonlyArray<[string, number]> = tree ? TREE : wanted.split(' ').map((key): [string, number] => [key, 0]);
    box.classList.toggle('storage-places--tree', tree);
    const rows: HTMLElement[] = [];
    if (tree) {
      // Map: one area; the folders from the first branch down to each place are rows, the places sit at their folder
      const items: Place[] = [];
      for (const [key] of keys) {
        const place = places.find((p) => p.key === key);
        if (place && !(ONLY_WHEN_SET.has(key) && !place.path)) items.push(place);
      }
      const { roots, loose } = buildPathTree(items);
      const area = element('section', 'storage-group');
      const append = (nodes: TreeNode<Place>[], depth: number): void => {
        for (const node of nodes) {
          const hasChildren = node.children.length > 0;
          const fold = foldControl(node.key, hasChildren);
          // A branch shows an open folder while its rows are listed below it
          const open = hasChildren && !collapsedNodes.has(node.key);
          const item = node.place ? row(node.place, depth, true, fold, open) : segmentRow(node, depth, fold, open);
          markTreeItem(item, depth, node.key, hasChildren);
          area.append(item);
          // A folded branch keeps its own rows out of the list; its places are still in the data
          if (!collapsedNodes.has(node.key)) {
            if (node.children.length > 0) append(node.children, depth + 1);
            // The folders Electron creates inside the data folder are one row, with their names in its tooltip
            if (node.place?.key === 'userData' && node.place.exists) {
              const electron: TreeNode<Place> = { segment: t('storage_electron_folders'), key: '', children: [] };
              const electronRow = segmentRow(electron, depth + 1, foldControl('', false), false, t('storage_electron_folders_tip'));
              markTreeItem(electronRow, depth + 1, `${node.key}#electron`, false);
              area.append(electronRow);
            }
          }
        }
      };
      append(roots, 0);
      for (const place of loose) {
        const item = row(place, 0, true);
        markTreeItem(item, 0, place.key, false);
        area.append(item);
      }
      // One tab stop for the whole map: the row that had the focus, else the first row; the arrows move inside it
      const focusedKey = (box.querySelector<HTMLElement>('[role="treeitem"]:focus-within') ?? undefined)?.dataset.nodeKey;
      area.setAttribute('role', 'tree');
      area.setAttribute('aria-label', t('storage_map_tree_label'));
      area.addEventListener('keydown', onTreeKey);
      const stop = (focusedKey !== undefined && Array.from(area.querySelectorAll<HTMLElement>('[role="treeitem"]')).find((el) => el.dataset.nodeKey === focusedKey)) || area.querySelector<HTMLElement>('[role="treeitem"]');
      if (stop) stop.tabIndex = 0;
      rows.push(area);
    } else {
      for (const [key, depth] of keys) {
        const place = places.find((p) => p.key === key);
        if (!place || (ONLY_WHEN_SET.has(key) && !place.path)) continue;
        rows.push(row(place, depth, false));
      }
    }
    box.replaceChildren(...rows);
  });
}

/** Draws the lists now, each time the settings page opens (folders appear later) and on a language change */
export function initStoragePlaces(): void {
  const modal = document.getElementById('settingsModal');
  if (!modal) return;
  new MutationObserver(() => {
    if (modal.style.display !== 'none') void renderStoragePlaces();
  }).observe(modal, { attributes: true, attributeFilter: ['style'] });
  // Map tab: the button turns every registered view decoration off (the skeleton) and back on; its label names the next action
  const mapToggle = document.getElementById('btnMapDecorations');
  mapToggle?.addEventListener('click', () => {
    const box = document.querySelector('.storage-places--tree');
    if (!box) return;
    setDecorationsOff(box, !allDecorationsOff(box));
    const off = allDecorationsOff(box);
    mapToggle.setAttribute('aria-pressed', String(off));
    // The two label keys are read from the markup (data-i18n-to-on, data-i18n-to-off)
    const key = off ? mapToggle.dataset.i18nToOn ?? '' : mapToggle.dataset.i18nToOff ?? '';
    mapToggle.dataset.i18n = key;
    mapToggle.textContent = t(key);
  });
  window.addEventListener('app:saveLocationChanged', () => void renderStoragePlaces());
  window.addEventListener('app:languageChanged', () => void renderStoragePlaces());
  void renderStoragePlaces();
}
