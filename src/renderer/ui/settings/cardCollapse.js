/**
 * A show/hide button on each settings card heading. Every card starts open; the button hides the rows of its card
 * and keeps the heading, so the card can be folded to its title. Pure view state: it is not stored, so every start
 * opens all cards again.
 */
import { t } from '../../core/i18n.js';

const CARD_SELECTOR = '.settings-section-card > h4[data-card-heading]';
let seq = 0;

function syncButton(btn, card) {
  const collapsed = card.classList.contains('is-collapsed');
  const icon = btn.querySelector('.material-symbols-outlined');
  if (icon) icon.textContent = collapsed ? 'expand_more' : 'expand_less';
  btn.setAttribute('aria-expanded', String(!collapsed));
  btn.title = t(collapsed ? 'tip_card_expand' : 'tip_card_collapse');
}

/** Adds the button to every card heading that does not have one yet. Safe to call again. */
export function initCardCollapse(root = document) {
  root.querySelectorAll(CARD_SELECTOR).forEach((heading) => {
    if (heading.querySelector(':scope > .card-collapse-btn')) return;
    const card = heading.parentElement;
    if (!card.id) card.id = `settings-card-${++seq}`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'card-collapse-btn';
    btn.setAttribute('aria-controls', card.id);
    const icon = document.createElement('span');
    icon.className = 'material-symbols-outlined';
    icon.ariaHidden = 'true';
    btn.appendChild(icon);
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      card.classList.toggle('is-collapsed');
      syncButton(btn, card);
      syncBulkButton();
    });
    heading.appendChild(btn);
    syncButton(btn, card);
  });
  wireBulkButton();
}

/** The cards of the tab that is shown now (hidden cards, such as area cards, are included). */
function activeTabCards() {
  return document.querySelectorAll('.settings-tab-content.active .settings-section-card');
}

/** The bulk button folds every card of the shown tab when any is open, else opens them all. */
function syncBulkButton() {
  const btn = document.getElementById('btnCardCollapseAll');
  if (!btn) return;
  const cards = [...activeTabCards()];
  const allCollapsed = cards.length > 0 && cards.every((card) => card.classList.contains('is-collapsed'));
  const label = btn.querySelector('[data-i18n]');
  const key = allCollapsed ? 'card_expand_all' : 'card_collapse_all';
  const tipKey = allCollapsed ? 'tip_card_expand_all' : 'tip_card_collapse_all';
  if (label) {
    label.dataset.i18n = key;
    label.textContent = t(key);
  }
  btn.dataset.i18nTitle = tipKey;
  btn.title = t(tipKey);
  btn.setAttribute('aria-expanded', String(!allCollapsed));
}

function wireBulkButton() {
  const btn = document.getElementById('btnCardCollapseAll');
  if (!btn || btn.dataset.wired) return;
  btn.dataset.wired = '1';
  btn.addEventListener('click', () => {
    const cards = [...activeTabCards()];
    const collapse = !cards.every((card) => card.classList.contains('is-collapsed'));
    cards.forEach((card) => {
      card.classList.toggle('is-collapsed', collapse);
      const cardBtn = card.querySelector(':scope > h4[data-card-heading] > .card-collapse-btn');
      if (cardBtn) syncButton(cardBtn, card);
    });
    syncBulkButton();
  });
  // Tab switches change which cards the button acts on
  document.querySelectorAll('.settings-tab-btn').forEach((tab) => {
    tab.addEventListener('click', () => setTimeout(syncBulkButton, 0));
  });
  syncBulkButton();
}

// The titles follow the language; the state (open or folded) does not change with it
window.addEventListener('app:languageChanged', () => {
  document.querySelectorAll('.card-collapse-btn').forEach((btn) => {
    const card = btn.closest('.settings-section-card');
    if (card) syncButton(btn, card);
  });
  syncBulkButton();
});
