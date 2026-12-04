/**
 * The start screen's install and folder tree. Each line is drawn from the main process's real checks
 * (engineAPI.getStartupStatus, src/main/startupStatus.ts): ✓ means the path exists, · means it does not.
 * The active install line follows how the app was started (portable or installed).
 */
import { t } from './i18n';

interface StatusItem {
  key: string;
  path: string;
  exists: boolean;
}

interface StartupStatusResult {
  installMode: 'installed' | 'portable';
  items: StatusItem[];
}

interface TreeRow {
  text: string;
  ok: boolean;
  active: boolean;
  indent: number;
}

async function readStatus(): Promise<StartupStatusResult | null> {
  const api = (window as unknown as { engineAPI?: { getStartupStatus?: () => Promise<StartupStatusResult> } }).engineAPI;
  if (!api?.getStartupStatus) return null;
  try {
    return await api.getStartupStatus();
  } catch {
    return null;
  }
}

function drawRows(pre: HTMLElement, rows: TreeRow[]): void {
  drawRows(pre, rows);
}

/** The STEP 2 part: the working folder and its settings file, from the same real checks as the start screen. */
export async function renderSaveLocationTree(pre: HTMLElement): Promise<void> {
  const status = await readStatus();
  if (!status) return;
  const item = (key: string) => status.items.find((i) => i.key === key);
  drawRows(pre, [
    { text: `${t('startup_tree_workspace')}  ${item('workspace')?.path ?? ''}`, ok: Boolean(item('workspace')?.exists), active: true, indent: 0 },
    { text: t('startup_tree_settings'), ok: Boolean(item('settings')?.exists), active: true, indent: 1 },
  ]);
}

export async function renderStartupTree(): Promise<void> {
  const pre = document.getElementById('startupTree');
  if (!pre) return;
  const status = await readStatus();
  if (!status) return;
  const item = (key: string) => status.items.find((i) => i.key === key);
  const has = (key: string) => Boolean(item(key)?.exists);
  const pathOf = (key: string) => item(key)?.path ?? '';
  const isPortable = status.installMode === 'portable';

  const rows: TreeRow[] = [
    { text: t('startup_tree_head'), ok: true, active: true, indent: 0 },
    { text: t('startup_tree_install'), ok: !isPortable && has('app'), active: !isPortable, indent: 0 },
    { text: `${t('startup_tree_app')}  ${pathOf('app')}`, ok: has('app'), active: !isPortable, indent: 1 },
    { text: t('startup_tree_portable'), ok: isPortable, active: isPortable, indent: 0 },
    { text: `${t('startup_tree_userdata')}  ${pathOf('userData')}`, ok: has('userData'), active: true, indent: 0 },
    { text: t('startup_tree_config'), ok: has('config'), active: true, indent: 1 },
    { text: t('startup_tree_secrets'), ok: has('secrets'), active: true, indent: 1 },
    { text: t('startup_tree_logs'), ok: has('logs'), active: true, indent: 1 },
    { text: t('startup_tree_fonts'), ok: has('fonts'), active: true, indent: 1 },
    { text: t('startup_tree_data'), ok: has('data'), active: true, indent: 1 },
    { text: t('startup_tree_notes'), ok: has('notes'), active: true, indent: 1 },
    { text: `${t('startup_tree_workspace')}  ${pathOf('workspace')}`, ok: has('workspace'), active: true, indent: 0 },
    { text: t('startup_tree_settings'), ok: has('settings'), active: true, indent: 1 },
  ];

  pre.replaceChildren(...rows.map((row) => {
    const line = document.createElement('span');
    line.className = `startup-tree__line ${row.active ? 'is-active' : 'is-idle'}`;
    line.textContent = `${'  '.repeat(row.indent)}${row.ok ? '✓' : '·'} ${row.text}\n`;
    return line;
  }));
}
