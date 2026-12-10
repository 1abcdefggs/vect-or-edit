/**
 * Font family and size of the AI chat (messages and input). Same choices as the editor toolbar, stored separately.
 * Nothing is applied until the user chooses, so the chat keeps its stylesheet look.
 */
import { readStorage, writeStorage } from '../../core/storage.js';
import { STORAGE_KEYS } from '../../core/constants.js';
import { clampFontSize, fillFontSizeSelect } from '../settings/fontSizeOptions.js';

const DEFAULT_SIZE = 12;

function setVar(dock, name, value) {
  if (value) dock.style.setProperty(name, value);
  else dock.style.removeProperty(name);
}

export function initChatFont() {
  const dock = document.getElementById('editorLlmChatDock');
  const family = document.getElementById('llmFontFamilySelect');
  const size = document.getElementById('llmFontSizeSelect');
  if (!dock || !family || !size) return;

  family.value = readStorage(STORAGE_KEYS.LLM_CHAT_FONT_FAMILY) || '';
  // Nothing stored must stay unset: clampFontSize(null) would give the smallest size
  const saved = readStorage(STORAGE_KEYS.LLM_CHAT_FONT_SIZE);
  const storedSize = saved ? clampFontSize(saved) : null;
  fillFontSizeSelect(size, storedSize ?? DEFAULT_SIZE);
  setVar(dock, '--llm-font-family', family.value);
  setVar(dock, '--llm-font-size', storedSize ? `${storedSize}px` : '');

  family.addEventListener('change', () => {
    writeStorage(STORAGE_KEYS.LLM_CHAT_FONT_FAMILY, family.value);
    setVar(dock, '--llm-font-family', family.value);
  });
  size.addEventListener('change', () => {
    writeStorage(STORAGE_KEYS.LLM_CHAT_FONT_SIZE, size.value);
    setVar(dock, '--llm-font-size', `${size.value}px`);
  });
}
