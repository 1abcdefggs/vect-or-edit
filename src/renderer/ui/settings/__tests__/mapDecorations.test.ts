import { describe, it, expect } from 'vitest';
import { registerDecoration, decorationIds, allDecorationsOff, setDecorationsOff } from '../mapDecorations';

/** A box with just the classList the registry uses (the test environment has no DOM) */
function fakeBox(): Element {
  const set = new Set<string>();
  return {
    classList: {
      contains: (c: string) => set.has(c),
      remove: (c: string) => void set.delete(c),
      toggle: (c: string, force?: boolean) => {
        const on = force ?? !set.has(c);
        if (on) set.add(c); else set.delete(c);
        return on;
      },
    },
    get size() { return set.size; },
  } as unknown as Element;
}
const classCount = (box: Element): number => (box as unknown as { size: number }).size;

describe('mapDecorations', () => {
  it('registers the first four parts', () => {
    expect(decorationIds()).toEqual(expect.arrayContaining(['glyphs', 'group', 'link', 'weight']));
  });

  it('turns every part off and back on', () => {
    const box = fakeBox();
    expect(allDecorationsOff(box)).toBe(false);
    setDecorationsOff(box, true);
    expect(allDecorationsOff(box)).toBe(true);
    for (const id of decorationIds()) expect(box.classList.contains(`deco-off-${id}`)).toBe(true);
    setDecorationsOff(box, false);
    expect(classCount(box)).toBe(0);
    expect(allDecorationsOff(box)).toBe(false);
  });

  it('a part added later follows the same switch, and is not added twice', () => {
    const before = decorationIds().length;
    registerDecoration('extra-test-part');
    registerDecoration('extra-test-part');
    expect(decorationIds().length).toBe(before + 1);
    const box = fakeBox();
    setDecorationsOff(box, true);
    expect(box.classList.contains('deco-off-extra-test-part')).toBe(true);
  });

  it('is not "all off" when one part is on', () => {
    const box = fakeBox();
    setDecorationsOff(box, true);
    box.classList.remove('deco-off-link');
    expect(allDecorationsOff(box)).toBe(false);
  });
});
