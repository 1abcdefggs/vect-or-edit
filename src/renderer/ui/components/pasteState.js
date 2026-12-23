// The "Paste" entry of the text menus: inactive, with the reason, while the clipboard holds no text
import { t } from '../../core/i18n.js';

/**
 * Sets the entry's state once the clipboard answers; the menu does not wait for it.
 * WHY enabled until then, and when the clipboard cannot be read: Paste is never blocked on a guess
 */
export function disablePasteWithoutText(button) {
  // The same read as Paste itself, so text from other apps counts
  navigator.clipboard.readText().then((text) => {
    if (text) return;
    button.disabled = true;
    button.title = t('ctx_paste_empty');
  }).catch(() => {});
}
