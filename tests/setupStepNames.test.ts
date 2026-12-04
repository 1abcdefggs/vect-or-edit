import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../src/renderer/locales/en.json';
import ja from '../src/renderer/locales/ja.json';

describe('setup step names', () => {
  it('names STEP 2 with its own key, not the settings page label', () => {
    const source = readFileSync('src/renderer/ui/ai/aiSetupController.js', 'utf-8');
    const keys = source.match(/const STEP_KEYS = \[(.*?)\]/)?.[1].split(',').map((k) => k.trim().slice(1, -1));
    expect(keys?.[1]).toBe('setup_step_workspace');
    expect(en.setup_step_workspace).toBeTruthy();
    expect(ja.setup_step_workspace).toBeTruthy();
  });
});
