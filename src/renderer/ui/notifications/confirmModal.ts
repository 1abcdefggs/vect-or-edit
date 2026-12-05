import { t } from '../../core/i18n.js';

export interface ConfirmModalOptions {
  title?: string;
  message: string;
  detail?: string;
  confirmText?: string;
  cancelText?: string;
  icon?: string;
  type?: 'primary' | 'warning' | 'info';
  /** Shown at once; the question on screen waits and comes back afterwards (the exit question) */
  urgent?: boolean;
}

export interface ModalChoice {
  id: string;
  text: string;
  /** The choice Enter picks, drawn in the accent color. Without one, Enter does nothing. */
  primary?: boolean;
  /** A choice that throws something away, drawn in red */
  danger?: boolean;
}

export interface ChoiceModalOptions extends Omit<ConfirmModalOptions, 'confirmText'> {
  choices: ModalChoice[];
  /** When set, a checkbox with this label sits in the footer. Read it with showChoiceModalWithCheckbox. */
  checkboxLabel?: string;
  /** Extra controls shown under the message */
  content?: HTMLElement;
}

export interface ChoiceModalResult {
  id: string | null;
  checked: boolean;
}

/**
 * A modal with a Cancel button and any number of action buttons. Resolves to the id of the chosen action,
 * or null when it is cancelled (Cancel, the close button, or Esc). Text is inserted as text, never as markup,
 * so file names and other user data are safe to pass.
 */
export function showChoiceModal(options: ChoiceModalOptions): Promise<string | null> {
  return showChoiceModalWithCheckbox(options).then((result) => result.id);
}

/**
 * What a key press answers: null cancels, undefined answers nothing. The key is used up here: without preventDefault
 * the same Enter also presses the button of the next question, which has the focus by then; a held key repeats.
 */
export function keyAnswer(e: Pick<KeyboardEvent, 'key' | 'repeat' | 'preventDefault'>, primaryId?: string): string | null | undefined {
  if (e.key !== 'Escape' && !(e.key === 'Enter' && primaryId)) return undefined;
  e.preventDefault();
  if (e.repeat) return undefined;
  return e.key === 'Escape' ? null : primaryId;
}

/** One question at a time: a later one waits, so no question is answered by being replaced */
const waiting: Array<{ options: ChoiceModalOptions; resolve: (result: ChoiceModalResult) => void }> = [];
let open: { entry: (typeof waiting)[number]; withdraw: () => void } | null = null;

let suspended = false;

function showNext(): void {
  if (open) return;
  const index = suspended ? waiting.findIndex((item) => item.options.urgent) : 0;
  const [entry] = index < 0 ? [] : waiting.splice(index, 1);
  if (entry) present(entry);
}

/** While exiting, only urgent questions are shown. The returned function brings the others back. */
export function suspendQuestions(): () => void {
  suspended = true;
  if (open && !open.entry.options.urgent) {
    open.withdraw();
    waiting.unshift(open.entry);
    open = null;
  }
  return () => {
    suspended = false;
    showNext();
  };
}

/** Like showChoiceModal, and also reports whether the checkbox was ticked when the modal closed. */
export function showChoiceModalWithCheckbox(options: ChoiceModalOptions): Promise<ChoiceModalResult> {
  return new Promise((resolve) => {
    const entry = { options, resolve };
    // A modal taken out of the page by other code no longer counts as open
    if (open && !document.getElementById('globalConfirmModal')) open = null;
    if (options.urgent && open) {
      open.withdraw();
      waiting.unshift(entry, open.entry);
      open = null;
    } else {
      waiting.push(entry);
    }
    showNext();
  });
}

function present(entry: (typeof waiting)[number]): void {
  const { options, resolve } = entry;
    const existing = document.getElementById('globalConfirmModal');
    if (existing) existing.remove();

    const title = options.title || t('confirm_title');
    const cancelText = options.cancelText || t('common_cancel');
    const icon = options.icon || (options.type === 'warning' ? 'warning' : 'info');
    const iconColor = options.type === 'warning' ? '#f59e0b' : 'var(--accent-color, #38bdf8)';
    const accentBg = options.type === 'warning' ? '#f59e0b' : 'var(--accent-color, #38bdf8)';
    // Text on the primary button: dark on the orange warning colour, the on-accent token on the blue one (4.5:1 in both modes)
    const onAccent = options.type === 'warning' ? '#000000' : 'var(--text-on-accent, #ffffff)';

    const modalOverlay = document.createElement('div');
    modalOverlay.id = 'globalConfirmModal';
    modalOverlay.className = 'modal-overlay';
    modalOverlay.style.cssText = `
      position: fixed;
      inset: 0;
      top: 38px;
      background: rgba(2, 6, 23, 0.82);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 10001;
      animation: fadeInModal 0.18s cubic-bezier(0.16, 1, 0.3, 1);
    `;

    modalOverlay.innerHTML = `
      <div class="settings-modal-dialog elevated-modal-card" style="width: 480px; max-width: 92vw; height: auto; padding: 0;">
        <div class="modal-header" style="padding: 14px 20px; border-bottom: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between; background: var(--hover-bg);">
          <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
            <span id="confirmIcon" class="material-symbols-outlined" style="font-size: var(--fs-22); color: ${iconColor}; flex-shrink: 0;"></span>
            <span id="confirmTitle" style="font-size: var(--fs-15); font-weight: 700; color: var(--text-main); min-width: 0; overflow-wrap: anywhere;"></span>
          </div>
          <button id="btnConfirmClose" class="toolbar-btn" style="background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 4px; display: flex; align-items: center;">
            <span class="material-symbols-outlined" style="font-size: var(--fs-19);">close</span>
          </button>
        </div>
        <div class="modal-body" style="padding: 20px 24px; display: flex; flex-direction: column; gap: 10px; color: var(--text-main); font-size: var(--fs-14); line-height: 1.55;">
          <div id="confirmMessage" style="font-weight: 600; color: var(--text-main); font-size: var(--fs-15); word-break: break-word;"></div>
          <div id="confirmDetail" style="display: none; font-size: var(--fs-13); color: var(--text-muted); background: var(--result-bg, rgba(0, 0, 0, 0.25)); padding: 8px 12px; border-radius: 6px; border: 1px solid var(--border-color); word-break: break-word; white-space: pre-line;"></div>
        </div>
        <div id="confirmFooter" class="modal-footer" style="padding: 12px 20px; border-top: 1px solid var(--border-color); display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 10px; background: var(--hover-bg);"></div>
      </div>
    `;

    const setText = (id: string, text: string) => {
      const el = modalOverlay.querySelector<HTMLElement>(`#${id}`);
      if (el) el.textContent = text;
    };
    setText('confirmIcon', icon);
    setText('confirmTitle', title);
    setText('confirmMessage', options.message);
    // A question that already fits in the title needs no body
    if (!options.message && !options.detail && !options.content) {
      modalOverlay.querySelector<HTMLElement>('.modal-body')!.style.display = 'none';
    }
    if (options.detail) {
      setText('confirmDetail', options.detail);
      modalOverlay.querySelector<HTMLElement>('#confirmDetail')!.style.display = 'block';
    }
    if (options.content) modalOverlay.querySelector('.modal-body')!.appendChild(options.content);
    modalOverlay.querySelector('#btnConfirmClose')?.setAttribute('title', t('tip_close'));

    const footer = modalOverlay.querySelector<HTMLElement>('#confirmFooter')!;
    let checkbox: HTMLInputElement | null = null;
    if (options.checkboxLabel) {
      const checkLabel = document.createElement('label');
      checkLabel.className = 'confirm-check-row confirm-check-row--footer';
      checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.id = 'confirmDontShowAgain';
      checkLabel.append(checkbox, document.createTextNode(options.checkboxLabel));
      footer.appendChild(checkLabel);
    }
    const baseStyle = 'padding: 7px 16px; font-size: var(--fs-13); border-radius: 6px; cursor: pointer;';
    const makeButton = (id: string, text: string, style: string) => {
      const btn = document.createElement('button');
      btn.id = id;
      btn.type = 'button';
      btn.className = 'toolbar-btn';
      btn.style.cssText = baseStyle + style;
      btn.textContent = text;
      footer.appendChild(btn);
      return btn;
    };

    const cleanup = (result: string | null) => {
      open = null;
      window.removeEventListener('keydown', handleKeyDown);
      modalOverlay.classList.add('toast-fadeout');
      setTimeout(() => modalOverlay.remove(), 150);
      resolve({ id: result, checked: checkbox?.checked ?? false });
      showNext();
    };

    open = {
      entry,
      withdraw: () => {
        window.removeEventListener('keydown', handleKeyDown);
        modalOverlay.remove();
      }
    };

    makeButton('btnConfirmCancel', cancelText, 'font-weight: 500; background: var(--hover-bg); color: var(--text-main); border: 1px solid var(--border-color);')
      .addEventListener('click', () => cleanup(null));

    const primary = options.choices.find((c) => c.primary);
    let primaryButton: HTMLElement | null = null;
    options.choices.forEach((choice) => {
      const style = choice.danger
        ? 'font-weight: 600; background: rgba(239, 68, 68, 0.15); color: var(--error-color); border: 1px solid rgba(239, 68, 68, 0.45);'
        : choice.primary
          ? `padding: 7px 18px; font-weight: 700; background: ${accentBg}; color: ${onAccent}; border: none; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);`
          : 'font-weight: 500; background: var(--hover-bg); color: var(--text-main); border: 1px solid var(--border-color);';
      const btn = makeButton(choice.primary ? 'btnConfirmOk' : `btnConfirmChoice_${choice.id}`, choice.text, style);
      btn.addEventListener('click', () => cleanup(choice.id));
      if (choice.primary) primaryButton = btn;
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      const answer = keyAnswer(e, primary?.id);
      if (answer !== undefined) cleanup(answer);
    };

    window.addEventListener('keydown', handleKeyDown);
    modalOverlay.querySelector('#btnConfirmClose')?.addEventListener('click', () => cleanup(null));

    document.body.appendChild(modalOverlay);

    // Focus the safe default: the primary action, or Cancel when no action is primary
    (primaryButton ?? modalOverlay.querySelector<HTMLElement>('#btnConfirmCancel'))?.focus();
}

/**
 * Displays a non-disruptive, highly visible modal dialog to confirm navigation or actions.
 * Returns a promise that resolves to true (confirmed) or false (cancelled).
 */
export async function showConfirmModal(options: ConfirmModalOptions): Promise<boolean> {
  const { confirmText, ...rest } = options;
  const result = await showChoiceModal({
    ...rest,
    choices: [{ id: 'confirm', text: confirmText || t('btn_confirm'), primary: true }]
  });
  return result === 'confirm';
}
