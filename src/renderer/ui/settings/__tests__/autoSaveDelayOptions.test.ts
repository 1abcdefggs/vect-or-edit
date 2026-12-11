import { describe, expect, it } from 'vitest';
import {
  DELAY_PRESETS_MS,
  formatDelayAmount
} from '../autoSaveDelayOptions.js';
import { AUTO_SAVE_DELAY_RANGE_MS } from '../../../editor/ui/autoSaveManager.js';

describe('autoSaveDelayOptions', () => {
  it('keeps every preset inside the allowed range', () => {
    for (const ms of DELAY_PRESETS_MS) {
      expect(ms).toBeGreaterThanOrEqual(AUTO_SAVE_DELAY_RANGE_MS.min);
      expect(ms).toBeLessThanOrEqual(AUTO_SAVE_DELAY_RANGE_MS.max);
    }
  });

  it('allows up to 60 minutes', () => {
    expect(AUTO_SAVE_DELAY_RANGE_MS.max).toBe(60 * 60 * 1000);
  });

  it('writes preset labels as the number only, the unit is the row heading', () => {
    expect(formatDelayAmount(1500)).toBe('1.5');
    expect(formatDelayAmount(30000)).toBe('30');
    expect(formatDelayAmount(300000)).toBe('5');
  });
});
