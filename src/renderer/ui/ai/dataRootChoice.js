/**
 * The choice that keeps app data and documents in one folder the user picks (SR-08).
 * Used on setup step 2 (applyNow false) and on the settings page (applyNow true).
 * Installed: a switch, off by default. Portable: no "No" choice, only "Choose a folder".
 * Setup: picking a folder only holds it in the main process; it is written when setup finishes (apply),
 * and dropped when setup is cancelled (cancel). Settings: the choice is written at once (applyNow).
 * The change takes effect after a restart.
 */
import { bindToggleSwitch } from '../components/toggleSwitch.js';

/**
 * @param {object} opts
 * @param {object} opts.api            window.engineAPI (chooseDataRoot, resetDataRoot, applyDataRoot, cancelDataRoot)
 * @param {'installed'|'portable'} opts.installMode
 * @param {HTMLElement} opts.switchEl    the toggle switch (installed)
 * @param {HTMLElement} [opts.chooseBtn] the "Choose a folder" button (portable)
 * @param {HTMLElement} [opts.pathEl]    shows the folder in use or picked
 * @param {HTMLElement} [opts.restartEl] shows the restart note once a change is written
 * @param {string|null} [opts.active]    the folder in use now (settings page), null for the default places
 * @param {boolean} [opts.applyNow]      write each change at once (settings page)
 * @param {(result: object) => void} [opts.onApplied] called with the apply result when applyNow writes
 */
export function bindDataRootChoice({
  api, installMode, switchEl, chooseBtn, pathEl, restartEl,
  active = null, applyNow = false, onApplied = null,
}) {
  const showPath = (path) => {
    if (pathEl) pathEl.textContent = path || '';
  };

  const showRestart = (changed) => {
    if (restartEl) restartEl.hidden = !changed;
  };

  const apply = async () => {
    const res = await (api?.applyDataRoot?.() ?? Promise.resolve({ ok: true, changed: false }));
    if (res?.changed) showRestart(true);
    onApplied?.(res);
    return res;
  };

  const choose = async () => {
    const res = await api?.chooseDataRoot?.();
    if (!res?.ok) return { ok: false, canceled: Boolean(res?.canceled) };
    showPath(res.path);
    if (applyNow) {
      const applied = await apply();
      if (!applied?.ok) return { ok: false, problem: applied?.problem };
    }
    return { ok: true };
  };

  const reset = async () => {
    await api?.resetDataRoot?.();
    showPath('');
    if (applyNow) await apply();
  };

  showPath(active);

  if (installMode === 'portable') {
    // Hide only the switch: the setup row (.first-run-setting) goes, the settings row keeps its button
    if (switchEl) {
      const row = switchEl.closest('.first-run-setting');
      (row ?? switchEl.closest('.toggle-switch-group') ?? switchEl).setAttribute('hidden', '');
    }
    if (chooseBtn) {
      chooseBtn.hidden = false;
      chooseBtn.addEventListener('click', () => void choose());
    }
    return { apply, cancel: cancelChoice };
  }

  let toggle = null;
  if (switchEl) {
    toggle = bindToggleSwitch(switchEl, {
      checked: Boolean(active),
      onChange: async (on) => {
        if (on) {
          const res = await choose();
          // Cancelled or refused: the switch returns to off without another change
          if (!res.ok) toggle?.sync(false);
        } else {
          await reset();
        }
      }
    });
  }
  return { apply, cancel: cancelChoice };

  function cancelChoice() {
    return api?.cancelDataRoot?.();
  }
}
