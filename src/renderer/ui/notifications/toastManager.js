import { showLogToastStrip } from './logToastStrip.js';
import { confirmClose } from './closeGuard.js';
import { t } from '../../core/i18n.js';

// options: durationMs, position ('top' | 'bottom'), notice (a name to find this toast by), dontShow { label, onChange }, inProgress (the work the message reports is still running)
export function showToast(message, type = 'info', action = null, options = {}) {
  // Toasts without action buttons go to the LOGS strip when the panel is open.
  const hasActions = Array.isArray(action) ? action.length > 0 : !!(action && action.label);
  // Auto-dismiss: 10s for info/success, 16s for warning/error (plenty of time to read), unless the caller says otherwise
  const duration = options.durationMs ?? ((type === 'warning' || type === 'error') ? 16000 : 10000);
  if (!hasActions && showLogToastStrip(message, type, duration)) return;

  const existing = document.getElementById('appToast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'appToast';
  toast.className = `app-toast toast-${type}`;
  if (options.position === 'bottom') toast.classList.add('toast-at-bottom');
  if (options.notice) toast.dataset.notice = options.notice;

  let iconSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
  if (type === 'success') {
    iconSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  } else if (type === 'warning') {
    iconSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
  } else if (type === 'error') {
    iconSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';
  }

  // WHY a turning arc instead of the kind's icon: a still "i" or check does not tell that the work goes on
  if (options.inProgress) {
    iconSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-9-9"/></svg>';
  }

  const actionsList = Array.isArray(action) ? action : (action && action.label ? [action] : []);
  // The message and the action labels are plain text: they are set with textContent, never parsed as HTML.
  // Only the icon (a fixed string chosen above) goes through innerHTML.
  const iconEl = document.createElement('span');
  iconEl.className = options.inProgress ? 'toast-icon is-in-progress' : 'toast-icon';
  iconEl.style.cssText = 'display: flex; align-items: center; flex-shrink: 0;';
  iconEl.innerHTML = iconSvg;

  const messageEl = document.createElement('span');
  messageEl.className = 'toast-message';
  messageEl.style.cssText = 'line-height: 1.45; word-break: break-word; white-space: pre-line;';
  messageEl.textContent = String(message ?? '');

  const actionsEl = document.createElement('div');
  actionsEl.className = 'toast-actions';
  actionsList.forEach((act, idx) => {
    const isSecondary = act.secondary || act.type === 'secondary';
    const btn = document.createElement('button');
    btn.className = isSecondary ? 'toast-action-btn secondary' : 'toast-action-btn';
    btn.type = 'button';
    btn.dataset.toastActionIdx = String(idx);
    if (isSecondary) btn.style.cssText = 'background: var(--overlay-hover); color: var(--overlay-fg); border: var(--border-width) solid var(--overlay-border);';
    btn.textContent = String(act.label ?? '');
    actionsEl.append(btn);
  });

  const closeEl = document.createElement('button');
  closeEl.className = 'toast-close-btn';
  closeEl.type = 'button';
  // WHY a word, not a check mark: the round check read as a "done" status, not as something to press
  closeEl.textContent = t('tip_close');

  toast.append(iconEl, messageEl, actionsEl, closeEl);
  if (options.dontShow) {
    const label = document.createElement('label');
    label.className = 'toast-dont-show';
    const box = document.createElement('input');
    box.type = 'checkbox';
    // Saved on the tick itself: the toast leaves on its own, so there may be no confirming press
    box.addEventListener('change', () => options.dontShow.onChange(box.checked));
    label.append(box, document.createTextNode(options.dontShow.label));
    toast.insertBefore(label, closeEl);
  }
  document.body.appendChild(toast);

  actionsList.forEach((act, idx) => {
    const actionBtn = toast.querySelector(`[data-toast-action-idx="${idx}"]`);
    if (actionBtn && typeof act.onClick === 'function') {
      actionBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        dismiss();
        act.onClick();
      });
    }
  });

  let timer = null;

  const dismiss = () => {
    if (timer) clearTimeout(timer);
    toast.classList.add('toast-fadeout');
    setTimeout(() => toast.remove(), 250);
  };

  const startTimer = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(dismiss, duration);
  };

  // Pause on hover so user can read comfortably
  toast.addEventListener('mouseenter', () => {
    if (timer) clearTimeout(timer);
  });
  toast.addEventListener('mouseleave', () => {
    startTimer();
  });

  const closeBtn = toast.querySelector('.toast-close-btn');
  if (closeBtn) {
    closeBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (await confirmClose('toast')) dismiss();
    });
  }

  startTimer();
}
