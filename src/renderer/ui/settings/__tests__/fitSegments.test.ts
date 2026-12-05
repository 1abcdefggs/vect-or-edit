import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../core/i18n.js', () => ({ t: (key: string) => key }));
vi.mock('../settingsStaticMarkup.js', () => ({ rowLabelId: () => '' }));
import { fitSegments } from '../choiceControls.js';

function hostWith(widths: Array<[number, number]>) {
  const classes = new Set<string>(['ui-segmented--stacked']);
  return {
    classes,
    classList: {
      remove: (name: string) => classes.delete(name),
      toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name))
    },
    querySelectorAll: () => widths.map(([scrollWidth, clientWidth]) => ({ scrollWidth, clientWidth }))
  };
}

describe('fitSegments', () => {
  it('stacks the buttons when one label does not fit', () => {
    const host = hostWith([[80, 100], [130, 100]]);
    fitSegments(host as any);
    expect(host.classes.has('ui-segmented--stacked')).toBe(true);
  });

  it('keeps the buttons side by side when every label fits', () => {
    const host = hostWith([[100, 100], [90, 100]]);
    fitSegments(host as any);
    expect(host.classes.has('ui-segmented--stacked')).toBe(false);
  });
});
