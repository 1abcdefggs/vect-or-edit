import { describe, it, expect, vi } from 'vitest';

vi.mock('electron', () => ({ app: {} }));

import { formatMemoryLine } from '../memoryLog';

describe('formatMemoryLine', () => {
  const processes = [
    { pid: 1, memory: { workingSetSize: 2048, privateBytes: 1024 * 100 } },
    { pid: 2, memory: { workingSetSize: 2048, privateBytes: 1024 * 700 } }
  ];

  it('sums private bytes and names the window process and the system headroom', () => {
    expect(formatMemoryLine('page loaded', processes, 2, { free: 1024 * 3000, swapFree: 1024 * 1000 })).toBe(
      '[Memory] page loaded: app 800 MB in 2 processes, window 700 MB, system free 3000 MB, swap free 1000 MB'
    );
  });

  it('falls back to the working set and leaves out what is not reported', () => {
    expect(formatMemoryLine('x', [{ pid: 1, memory: { workingSetSize: 1024 * 50 } }], 9, { free: 1024 })).toBe(
      '[Memory] x: app 50 MB in 1 processes, system free 1 MB'
    );
  });
});
