import { t } from '../../core/i18n.js';
import { showToast } from '../../ui/notifications/toastManager.js';
import { addUserNote } from '../../search/userNote.js';
import { cleanTerm, isLongSelection } from '../../../shared/userNote';

let activeForm = null;

/** The font the editor text uses right now (size and family), so the form is written in the same size as the document. */
function editorTextFont() {
  const lines = document.querySelector('.monaco-editor .view-lines');
  if (!lines) return null;
  const cs = getComputedStyle(lines);
  return { size: cs.fontSize, family: cs.fontFamily };
}

export function closeAddInfoForm() {
  if (activeForm) {
    document.removeEventListener('mousedown', activeForm.onOutside, true);
    activeForm.el.remove();
    activeForm = null;
  }
}

/**
 * A small form that takes the place of the menu it was opened from: the selected text is the term, the user writes the information.
 * Save embeds the text and adds it to the Knowledge (search/userNote.js).
 */
export function openAddInfoForm({ selectedText, left, top }) {
  closeAddInfoForm();
  const term = String(selectedText || '').trim();
  if (!term) return;

  const el = document.createElement('div');
  el.className = 'add-info-form';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', t('add_info_title'));

  const head = document.createElement('div');
  head.className = 'add-info-form__head';
  const title = document.createElement('div');
  title.className = 'add-info-form__title';
  title.textContent = t('add_info_title');
  const btnClose = document.createElement('button');
  btnClose.type = 'button';
  btnClose.className = 'add-info-form__close';
  btnClose.textContent = '×';
  btnClose.title = t('btn_add_info_close');
  btnClose.setAttribute('aria-label', t('btn_add_info_close'));
  head.append(title, btnClose);

  // A sentence or a passage is shown as a quote (read only); the user gives the note a short name of their own
  const isLong = isLongSelection(term);
  let quote = null;
  if (isLong) {
    quote = document.createElement('div');
    quote.className = 'add-info-form__quote-block';
    const quoteLabel = document.createElement('div');
    quoteLabel.className = 'add-info-form__label';
    quoteLabel.textContent = t('add_info_quote_label');
    const quoteText = document.createElement('div');
    quoteText.className = 'add-info-form__quote';
    quoteText.textContent = term;
    quoteText.title = term;
    quote.append(quoteLabel, quoteText);
  }

  const termLabel = document.createElement('label');
  termLabel.className = 'add-info-form__label';
  termLabel.textContent = t('add_info_term_label');
  const termInput = document.createElement('input');
  termInput.type = 'text';
  termInput.className = 'add-info-form__input';
  termInput.value = isLong ? '' : cleanTerm(term);
  if (isLong) termInput.placeholder = t('add_info_name_placeholder');
  termInput.maxLength = 200;
  termLabel.appendChild(termInput);

  const textLabel = document.createElement('label');
  textLabel.className = 'add-info-form__label';
  textLabel.textContent = t('add_info_text_label');
  const textArea = document.createElement('textarea');
  textArea.className = 'add-info-form__input add-info-form__text';
  textArea.rows = 4;
  textArea.maxLength = 4000;
  textArea.placeholder = t('add_info_text_placeholder');
  textLabel.appendChild(textArea);

  const error = document.createElement('div');
  error.className = 'add-info-form__error';
  error.hidden = true;

  const row = document.createElement('div');
  row.className = 'add-info-form__row';
  const count = document.createElement('span');
  count.className = 'add-info-form__hint';
  const hint = document.createElement('span');
  hint.className = 'add-info-form__hint add-info-form__hint--keys';
  hint.textContent = t('add_info_hint_keys');
  const btnSave = document.createElement('button');
  btnSave.type = 'button';
  btnSave.className = 'add-info-form__btn add-info-form__btn--primary';
  btnSave.textContent = t('btn_add_info_save');
  row.append(hint, count, btnSave);

  const font = editorTextFont();
  if (font) {
    for (const field of [termInput, textArea]) {
      field.style.fontSize = font.size;
      field.style.fontFamily = font.family;
    }
    quote?.querySelector('.add-info-form__quote')?.style.setProperty('font-size', font.size);
  }

  el.append(head, ...(quote ? [quote] : []), termLabel, textLabel, error, row);

  // Add works when both fields are filled; an empty field is marked once the user has started typing
  let touched = false;
  const refresh = () => {
    const nameOk = termInput.value.trim().length > 0;
    const textOk = textArea.value.trim().length > 0;
    btnSave.disabled = !(nameOk && textOk);
    termInput.classList.toggle('add-info-form__input--need', touched && !nameOk);
    textArea.classList.toggle('add-info-form__input--need', touched && !textOk);
    count.textContent = `${textArea.value.length} / ${textArea.maxLength}`;
  };
  const onInput = () => { touched = true; refresh(); };
  termInput.addEventListener('input', onInput);
  textArea.addEventListener('input', onInput);
  refresh();

  const save = async () => {
    if (btnSave.disabled) return;
    btnSave.disabled = true;
    btnSave.textContent = t('add_info_saving');
    error.hidden = true;
    const res = await addUserNote(termInput.value, textArea.value);
    if (res.ok) {
      closeAddInfoForm();
      showToast(t('toast_user_note_added', { count: res.noteCount }), 'success');
      return;
    }
    btnSave.textContent = t('btn_add_info_save');
    refresh();
    error.textContent = t(res.errorCode);
    error.hidden = false;
  };

  btnSave.addEventListener('click', save);
  btnClose.addEventListener('click', closeAddInfoForm);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeAddInfoForm(); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !btnSave.disabled) { e.preventDefault(); save(); }
  });

  const width = 320;
  el.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
  el.style.top = `${Math.max(8, top)}px`;
  document.body.appendChild(el);
  // The form takes the place of the menu; when its real height does not fit below that point, it moves up just enough
  const overflow = el.getBoundingClientRect().bottom - (window.innerHeight - 8);
  if (overflow > 0) el.style.top = `${Math.max(8, top - overflow)}px`;

  // A click outside closes the form only while nothing is written; typed text is never lost by a stray click
  const onOutside = (e) => { if (!el.contains(e.target) && !textArea.value.trim()) closeAddInfoForm(); };
  document.addEventListener('mousedown', onOutside, true);
  activeForm = { el, onOutside };
  (isLong ? termInput : textArea).focus();
}
