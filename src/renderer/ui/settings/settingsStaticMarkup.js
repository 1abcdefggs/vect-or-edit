/**
 * Shared markup of the settings page: card headings, the frame of a row and the text of a row (label and description).
 * settingsModal.html keeps one placeholder per heading or row; renderStaticSettingsText fills them at startup.
 * The string builders are pure (no DOM), so they can be checked without a window.
 */

import { MENU_DROPDOWNS } from '../layout/menuDefinitions.js';

const escapeAttr = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** The icon and the title of a card heading (the h4 keeps its own element). */
export function cardHeadingMarkup({ icon, key, text }) {
  return `<span class="material-symbols-outlined">${icon}</span><span data-i18n="${key}">${text}</span>`;
}

/**
 * A link under a description that opens another place of the settings page: a tab, and optionally a card of it
 * (its heading key). It sits outside the description, because the description is re-rendered on a locale change.
 */
export function settingJumpMarkup({ key, text, tab, card }) {
  return `<button type="button" class="settings-link settings-link--jump" data-open-settings-tab="${escapeAttr(tab)}"`
    + `${card ? ` data-open-settings-card="${escapeAttr(card)}"` : ''}>`
    + `<span data-i18n="${key}">${text}</span><span class="material-symbols-outlined" aria-hidden="true">chevron_right</span></button>`;
}

/**
 * The reason a row is inactive, written under its description. It starts hidden; the code that locks the row shows it
 * (found by id). It does not use the setting-desc class, because the description class is rendered as a bullet list.
 * An optional ui key ("set:...") is kept as data-ui.
 */
export function settingReasonMarkup({ id, key, text, ui }) {
  return `<div class="setting-reason" id="${escapeAttr(id)}"${ui ? ` data-ui="${escapeAttr(ui)}"` : ''} hidden data-i18n="${key}">${text}</div>`;
}

/**
 * The label and the description inside a row's text block. An optional icon (a Material Symbols name) stands before the label.
 * An optional reason ({ id, key, text, ui }) stands under the description, an optional jump ({ key, text, tab, card })
 * adds a link to another place of the settings page under that.
 * @param {{ labelKey: string, labelText: string, descKey: string, descText: string, icon?: string,
 *   reason?: { id: string, key: string, text: string, ui?: string },
 *   jump?: { key: string, text: string, tab: string, card?: string } }} parts
 */
export function settingTextMarkup({ labelKey, labelText, descKey, descText, icon, reason, jump }) {
  // A block without a label key (a description with its reason only) has no label line
  const label = !labelKey ? ''
    : icon
    ? `<div class="setting-label setting-label--icon"><span class="material-symbols-outlined setting-label-icon" aria-hidden="true">${icon}</span><span data-i18n="${labelKey}">${labelText}</span></div>`
    : `<div class="setting-label" data-i18n="${labelKey}">${labelText}</div>`;
  return label
    // A row without a description key (a label with its controls only) has no description line
    + (descKey ? `<div class="setting-desc" data-i18n="${descKey}">${descText}</div>` : '')
    + (reason?.id && reason?.key ? settingReasonMarkup(reason) : '')
    + (jump?.key && jump?.tab ? settingJumpMarkup(jump) : '');
}

/** Placeholder attributes for a card heading (used in settingsModal.html). */
export function cardHeadingAttributes({ icon, key, text }) {
  return ` data-card-heading data-icon="${escapeAttr(icon)}" data-key="${escapeAttr(key)}" data-text="${escapeAttr(text)}"`;
}

/** Placeholder attributes for a row's text block (used in settingsModal.html). */
export function settingTextAttributes({ labelKey, labelText, descKey, descText, icon }) {
  return ` data-setting-text data-label-key="${escapeAttr(labelKey)}" data-label-text="${escapeAttr(labelText)}"${icon ? ` data-icon="${escapeAttr(icon)}"` : ''}`
    + ` data-desc-key="${escapeAttr(descKey)}" data-desc-text="${escapeAttr(descText)}"`;
}

/** The classes of a row frame. variant "stack" puts the control under the heading. */
export function settingRowClasses(variant) {
  return variant === 'stack' ? ['setting-item', 'setting-item--stack'] : ['setting-item'];
}

/** Gives every row placeholder its frame classes. Existing classes (e.g. settings-subpanel) stay. */
export function renderSettingRows(root = document) {
  root.querySelectorAll('[data-setting-row]').forEach((el) => {
    el.classList.add(...settingRowClasses(el.dataset.settingRow));
  });
}

/** Fills every placeholder under root. Runs at startup, after the locale is loaded. */
export function renderStaticSettingsText(root = document) {
  renderSettingRows(root);
  root.querySelectorAll('[data-card-heading]').forEach((el) => {
    el.innerHTML = cardHeadingMarkup({ icon: el.dataset.icon, key: el.dataset.key, text: el.dataset.text });
  });
  root.querySelectorAll('[data-setting-text]').forEach((el) => {
    el.innerHTML = settingTextMarkup({
      labelKey: el.dataset.labelKey,
      labelText: el.dataset.labelText,
      icon: el.dataset.icon,
      descKey: el.dataset.descKey,
      descText: el.dataset.descText,
      reason: el.dataset.reasonKey
        ? { id: el.dataset.reasonId, key: el.dataset.reasonKey, text: el.dataset.reasonText ?? '', ui: el.dataset.reasonUi }
        : undefined,
      jump: el.dataset.jumpKey
        ? { key: el.dataset.jumpKey, text: el.dataset.jumpText ?? '', tab: el.dataset.jumpTab, card: el.dataset.jumpCard }
        : undefined
    });
  });
  root.querySelectorAll('[data-menu-items]').forEach((el) => {
    el.querySelector('.setting-desc')?.insertAdjacentHTML('afterend', menuItemListMarkup(el.dataset.menuItems));
  });
  nameRowControls(root);
}

/**
 * The items of one menu dropdown as a list: each item's name and its tip. The list is read from the definition the
 * menu itself uses (menuDefinitions.js), so an item added there shows here too. Separators are left out.
 */
export function menuItemListMarkup(menu) {
  const headings = MENU_GROUP_HEADINGS[menu];
  const itemMarkup = (item) => `<li><span data-i18n="${escapeAttr(item.label)}"></span> — <span data-i18n="${escapeAttr(item.tip)}"></span>`
    + `${item.settingsJump ? ` ${settingJumpMarkup({ key: 'setting_jump_display_language', text: '', ...item.settingsJump })}` : ''}</li>`;
  if (!headings) {
    const items = (MENU_DROPDOWNS[menu] ?? []).filter((item) => !item.separator && !item.hidden);
    return `<ul class="desc-list menu-item-list">${items.map(itemMarkup).join('')}</ul>`;
  }
  // Split at the separators of the real menu; an item that starts hidden is left out, and a group left empty is dropped
  const groups = [[]];
  (MENU_DROPDOWNS[menu] ?? []).forEach((item) => {
    if (item.separator) groups.push([]);
    else if (!item.hidden) groups[groups.length - 1].push(item);
  });
  return groups.map((group, i) => ({ group, heading: headings[i] })).filter(({ group }) => group.length)
    .map(({ group, heading }) => `<h5 class="menu-group-heading" data-i18n="${escapeAttr(heading)}"></h5>`
      + `<ul class="desc-list menu-item-list">${group.map(itemMarkup).join('')}</ul>`).join('');
}

/** Heading keys for the groups of a menu, in the order the separators split it (File: workspace, create/open, save, close, app). */
const MENU_GROUP_HEADINGS = {
  menuDropdownFile: ['menu_group_file_workspace', 'menu_group_file_create_open', 'menu_group_file_save', 'menu_group_file_close', 'menu_group_file_app']
};

let labelSeq = 0;
/** The id of a row's label, given one when it has none. Controls point at it with aria-labelledby. */
export function rowLabelId(label) {
  if (!label.id) label.id = `setting-label-${++labelSeq}`;
  return label.id;
}

/**
 * Names the inputs of a row (number, password, checkbox, text) after the row's label, so a screen reader says what
 * they set. Controls that already have a name (aria-label or aria-labelledby) are left as they are.
 */
export function nameRowControls(root = document) {
  root.querySelectorAll('[data-setting-row]').forEach((row) => {
    const label = row.querySelector('.setting-label');
    if (!label) return;
    row.querySelectorAll('input:not([type="hidden"]), textarea').forEach((el) => {
      if (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) return;
      el.setAttribute('aria-labelledby', rowLabelId(label));
    });
  });
}
