/**
 * The information panel of one dictionary: state, what a reader needs (versions, source, license, model), the technical
 * fields folded, and the notice of the package folded.
 * WHY textContent only, everywhere here: the texts come from a file of the dictionary and must never be read as HTML
 */
import { t } from '../core/i18n.js';
import { openExternalUrl } from '../core/externalActions.js';

const isWebUrl = (text) => /^https?:\/\/\S+$/i.test(text || '');

/** "CC BY 4.0" for the address of a Creative Commons license; any other text as it is */
export function licenseName(license) {
  const cc = /^https?:\/\/creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)\/(\d+(?:\.\d+)?)/i.exec(license || '');
  if (!cc) return license;
  if (cc[1].toLowerCase() === 'publicdomain') return cc[2].toLowerCase() === 'zero' ? `CC0 ${cc[3]}` : license;
  return `CC ${cc[2].toUpperCase()} ${cc[3]}`;
}

/** The state as a badge, and the reason in words when something is not in use. `note` is the text for the slot's compatibility */
export function slotState(slot, note) {
  const compat = slot?.compat;
  if (compat?.errorCode || compat?.state === 'unreadable') return { kind: 'off', key: 'kb_info_state_off', reason: note };
  // WHY not "not in use": the text search still finds its words
  if (compat?.state === 'excluded') return { kind: 'part', key: 'kb_info_state_text', reason: note };
  return { kind: 'ok', key: 'kb_info_state_ok', reason: note };
}

const withDimension = (model, dimension) => `${model}${dimension ? ` (${dimension})` : ''}`;
// Shown by name in the panel; every other field of the header goes to the details
const NAMED_FIELDS = ['label', 'version', 'license'];

/** The rows of the panel. facts: [{ key, value, url? }]; details: [[field name as in the file, value]] */
export function slotInfoRows(res, slot) {
  const header = res.header || {};
  const sources = res.sources || [];
  const facts = [];
  const add = (key, value, url) => {
    if (value !== null && value !== undefined && value !== '') facts.push({ key, value: String(value), ...(isWebUrl(url) ? { url } : {}) });
  };
  add('kb_info_items', typeof res.itemCount === 'number' ? res.itemCount.toLocaleString() : res.itemCount);
  // WHY two names: a package has its own version, and the data it was made from has another one
  add(res.sources ? 'kb_info_package_version' : 'kb_info_version', header.version);

  const licenses = new Map();
  const noteLicense = (license, owner) => {
    if (license) licenses.set(license, [...(licenses.get(license) || []), owner]);
  };
  for (const s of sources) {
    const name = s.label || s.id;
    add('kb_info_source', name, s.url);
    add('kb_info_source_version', s.version);
    add('kb_info_creator', s.creator);
    add('kb_info_publisher', s.publisher);
    add('kb_info_citation', s.citation);
    noteLicense(s.license, name);
  }
  noteLicense(header.license, header.label || slot?.name);
  for (const [license, owners] of licenses) {
    // The owners are named only when the licenses differ
    add('kb_info_license', licenses.size > 1 ? `${licenseName(license)} (${owners.join(', ')})` : licenseName(license), license);
  }

  const c = slot?.compat || {};
  if (c.kbModel && c.kbModel === c.modelId) add('kb_info_model', withDimension(c.kbModel, c.kbDimension));
  else {
    if (c.kbModel) add('kb_info_file_model', withDimension(c.kbModel, c.kbDimension));
    if (c.modelId) add('kb_info_selected_model', withDimension(c.modelId, c.modelDimension));
  }

  const details = Object.entries(header)
    .filter(([key, value]) => !NAMED_FIELDS.includes(key) && value !== null && value !== undefined && value !== '')
    .map(([key, value]) => [key, typeof value === 'object' ? JSON.stringify(value) : String(value)]);
  for (const s of sources) details.push(['source id', s.id]);
  return { facts, details };
}

/** NOTICE.md as blocks: headings, lists and paragraphs. Every word stays; only the marks "#", "-" and "`" go */
export function noticeBlocks(text) {
  const blocks = [];
  let open = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    const plain = (s) => s.replace(/`([^`]+)`/g, '$1');
    const heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(line);
    const item = /^[-*]\s+(.*)$/.exec(line);
    if (!line) open = null;
    else if (heading) { blocks.push({ type: 'heading', text: plain(heading[1]) }); open = null; }
    else if (item) {
      if (open?.type !== 'list') { open = { type: 'list', items: [] }; blocks.push(open); }
      open.items.push(plain(item[1]));
    } else if (open?.type === 'list') open.items[open.items.length - 1] += ` ${plain(line)}`;
    else if (open?.type === 'text') open.text += `\n${plain(line)}`;
    else { open = { type: 'text', text: plain(line) }; blocks.push(open); }
  }
  return blocks;
}

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function factList(rows) {
  const list = el('dl', 'slot-info__facts');
  for (const { label, value, url } of rows) {
    const dd = el('dd', '', url ? undefined : value);
    if (url) {
      const link = el('a', '', value);
      link.href = url;
      link.title = url;
      link.addEventListener('click', (e) => { e.preventDefault(); openExternalUrl(url); });
      dd.append(link);
    }
    list.append(el('dt', '', label), dd);
  }
  return list;
}

function folded(title, body) {
  const box = el('details', 'slot-info__fold');
  box.append(el('summary', '', title), body);
  return box;
}

/** Name, state badge and the reason: known without reading the file, so it is there at once */
export function slotInfoHead(name, slot, note) {
  const state = slotState(slot, note);
  const head = el('div', 'slot-info__head');
  head.append(el('strong', '', name), el('span', `slot-info__badge is-${state.kind}`, t(state.key)));
  if (state.reason) head.append(el('p', 'slot-info__reason', state.reason));
  return head;
}

/** Reads the header of the dictionary and draws the rows. Entries are never shown */
export async function renderSlotInfo(container, slot) {
  container.textContent = '';
  let res;
  try {
    res = await window.engineAPI.getSlotInfo(slot.id);
  } catch (err) {
    res = { success: false, error: String(err) };
  }
  // A second call may have drawn the panel while this one was waiting
  container.textContent = '';
  if (!res?.success) {
    container.append(el('p', 'slot-info__reason', res?.errorCode ? t(res.errorCode, res.errorParams || {}) : (res?.error || t('kb_info_failed'))));
    return;
  }
  if (res.encrypted) container.append(el('p', 'slot-info__reason', t('kb_info_encrypted')));
  const { facts, details } = slotInfoRows(res, slot);
  container.append(factList(facts.map((f) => ({ ...f, label: t(f.key) }))));
  if (res.notice) {
    const body = el('div', 'slot-info__notice');
    for (const block of noticeBlocks(res.notice)) {
      if (block.type === 'list') {
        const ul = el('ul');
        ul.append(...block.items.map((item) => el('li', '', item)));
        body.append(ul);
      } else body.append(el('p', block.type === 'heading' ? 'slot-info__notice-title' : '', block.text));
    }
    container.append(folded(t('kb_info_notice'), body));
  }
  if (details.length) container.append(folded(t('kb_info_details'), factList(details.map(([label, value]) => ({ label, value })))));
}
