import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('the embedding switch while the model is installed', () => {
  it('hides its name by opacity, so screen readers keep it', () => {
    const css = readFileSync(new URL('../css/sidebar.css', import.meta.url), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
      .filter(([, selector]) => selector.includes('[data-installing="true"] .ai-switch-pill__name > :not('));
    expect(rules).toHaveLength(1);
    expect(rules[0][1]).not.toContain(',');
    expect(rules[0][2]).toContain('opacity: 0');
    expect(rules[0][2]).not.toContain('visibility');
  });
});
