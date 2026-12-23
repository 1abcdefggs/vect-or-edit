import { beforeEach, describe, expect, it, vi } from 'vitest';

// Placement of the right-click menu with the candidates above or beside it (node environment: a minimal DOM stub)
let onChips: () => void;
let layout: 'above' | 'right';
let menu: ReturnType<typeof makeMenu>;

// The entries are 280 x 360; the candidates are 280 wide and 260 high, and count for the menu only when they stand above
function makeMenu() {
  const classes = new Set<string>();
  const layoutButton = { style: { display: '' } };
  const chips = { style: { top: '' }, offsetWidth: 280, offsetHeight: 260, querySelector: () => layoutButton };
  let answered = false;
  return {
    classes,
    chips,
    layoutButton,
    candidatesLayout: layout,
    style: { left: '', top: '' },
    answer: () => { answered = true; },
    classList: { add: (c: string) => classes.add(c), remove: (...c: string[]) => c.forEach((x) => classes.delete(x)) },
    querySelector: () => (answered ? chips : null),
    contains: () => false,
    remove: () => {},
    offsetWidth: 280,
    get offsetHeight() { return answered && classes.size === 0 ? 620 : 360; }
  };
}

vi.mock('../core/constants', () => ({ STORAGE_KEYS: {}, DEFAULTS: {} }));
vi.mock('../editor/ui/contextMenuBuilders', () => ({
  buildPillMenu: vi.fn(),
  buildPatternAMenu: (options: { onChips: () => void }) => {
    onChips = options.onChips;
    menu = makeMenu();
    return menu;
  }
}));

const open = async (x: number, y: number, width = 1200, avoidTopY?: number) => {
  vi.stubGlobal('window', { innerWidth: width, innerHeight: 880 });
  const { showSelectionPopoverMenu } = await import('../editor/ui/contextMenuManager.js');
  showSelectionPopoverMenu(x, y, 'word', null, 'context', avoidTopY);
  const before = { ...menu.style };
  menu.answer();
  onChips();
  return before;
};

beforeEach(() => {
  layout = 'right';
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('document', { addEventListener: () => {}, body: { appendChild: () => {} } });
});

describe('right-click menu placement', () => {
  it('keeps the entries still and puts the candidates on the right', async () => {
    const before = await open(100, 100);
    expect(menu.style).toEqual(before);
    expect([...menu.classes]).toEqual(['candidates-right']);
    expect(menu.chips.style.top).toBe('');
  });

  it('puts them on the left when the right has no room, without moving the entries', async () => {
    const before = await open(700, 100);
    expect(menu.style).toEqual(before);
    expect([...menu.classes]).toEqual(['candidates-left']);
  });

  it('falls back to above when neither side has room, keeping the stored choice', async () => {
    await open(100, 100, 560);
    expect([...menu.classes]).toEqual([]);
    expect(menu.candidatesLayout).toBe('right');
    // The taller menu is placed again so it stays inside the window
    expect(parseInt(menu.style.top, 10) + 620).toBeLessThanOrEqual(880);
  });

  it('hides the layout button only while a stored column has no room', async () => {
    await open(100, 100, 560);
    expect(menu.layoutButton.style.display).toBe('none');
    vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 880 });
    onChips();
    expect(menu.layoutButton.style.display).toBe('');
    layout = 'above';
    await open(100, 100, 560);
    expect(menu.layoutButton.style.display).toBe('');
  });

  it('lifts a column that would cover the selected line', async () => {
    // The entries flip above the selected line at 600: the menu spans 230 to 590, the shorter column needs no lift
    await open(100, 640, 1200, 600);
    expect(menu.style.top).toBe('230px');
    expect(menu.chips.style.top).toBe('');
    menu.chips.offsetHeight = 500;
    onChips();
    expect(menu.chips.style.top).toBe('-140px');
  });

  it('uses the real size of the menu with the candidates above', async () => {
    layout = 'above';
    await open(100, 500);
    expect([...menu.classes]).toEqual([]);
    expect(menu.style.top).toBe('40px');
  });
});
