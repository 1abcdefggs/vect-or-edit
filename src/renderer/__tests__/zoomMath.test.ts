import { describe, expect, it } from 'vitest';
import { apparentFontPx, isTickLabelAlwaysShown, nextZoomStep, popupLeft, sampleCssPx, zoomKeyAction } from '../ui/zoomMath.js';

const key = (k: string, extra: Partial<{ ctrlKey: boolean; altKey: boolean; metaKey: boolean }> = {}) =>
  zoomKeyAction({ key: k, ctrlKey: true, altKey: false, metaKey: false, ...extra });

describe('nextZoomStep', () => {
  it('goes to the next multiple of 10', () => {
    expect(nextZoomStep(1, 1, 0.5, 1.5)).toBe(1.1);
    expect(nextZoomStep(1.1, 1, 0.5, 1.5)).toBe(1.2);
    expect(nextZoomStep(1.05, 1, 0.5, 1.5)).toBe(1.1);
    expect(nextZoomStep(1.05, -1, 0.5, 1.5)).toBe(1);
    expect(nextZoomStep(1.1, -1, 0.5, 1.5)).toBe(1);
  });
  it('stays inside the range', () => {
    expect(nextZoomStep(1.5, 1, 0.5, 1.5)).toBe(1.5);
    expect(nextZoomStep(1.5, 1, 0.5, 3)).toBe(1.6);
    expect(nextZoomStep(0.5, -1, 0.5, 1.5)).toBe(0.5);
  });
});

describe('zoomKeyAction', () => {
  it('reads Ctrl with plus, equals, minus and zero', () => {
    expect([key('+'), key('='), key('-'), key('0')]).toEqual(['in', 'in', 'out', 'reset']);
  });
  it('ignores other keys and Ctrl with Alt or Meta, or no Ctrl', () => {
    expect(key('Insert')).toBeNull();
    expect(key('+', { altKey: true })).toBeNull();
    expect(key('0', { metaKey: true })).toBeNull();
    expect(key('-', { ctrlKey: false })).toBeNull();
  });
});

describe('isTickLabelAlwaysShown', () => {
  it('shows every 10% up to 150 and every 50% above', () => {
    expect([50, 60, 100, 150].every((p) => isTickLabelAlwaysShown(p, 50))).toBe(true);
    expect([150, 200, 250, 300].every((p) => isTickLabelAlwaysShown(p, 150))).toBe(true);
    expect(isTickLabelAlwaysShown(160, 150)).toBe(false);
  });
});

describe('popupLeft', () => {
  const base = { width: 500, fullWidth: 620, windowWidth: 1920 };
  it('is left-aligned to the button when both columns fit', () => {
    expect(popupLeft({ ...base, buttonLeft: 300, buttonRight: 390 })).toBe(300);
  });
  it('is clamped with the full width, the same with and without the second column', () => {
    const at = { buttonLeft: 1600, buttonRight: 1690, fullWidth: 620, windowWidth: 1920 };
    expect(popupLeft({ ...at, width: 500 })).toBe(1292);
    expect(popupLeft({ ...at, width: 620 })).toBe(1292);
  });
  it('reaches under the button and stays inside the window', () => {
    expect(popupLeft({ buttonLeft: 700, buttonRight: 790, width: 300, fullWidth: 620, windowWidth: 800 })).toBe(490);
    expect(popupLeft({ buttonLeft: 0, buttonRight: 90, width: 300, fullWidth: 620, windowWidth: 400 })).toBe(8);
  });
});

describe('editor text sizes', () => {
  it('gives the apparent size in whole px', () => {
    expect(apparentFontPx(16, 1.2)).toBe(19);
  });
  it('makes up for the counter-scale of a held popup', () => {
    expect(sampleCssPx(16, 1.2, null)).toBe(16);
    expect(sampleCssPx(16, 1.5, 1)).toBe(24);
  });
});
