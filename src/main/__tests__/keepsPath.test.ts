import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {} }));
vi.mock('../windowManager', () => ({ getMainWindow: () => null }));

const { decodeText, keepsPath } = await import('../fileSystem');
const keeps = (bytes: number[]) => keepsPath(decodeText(Buffer.from(bytes)));

describe('keepsPath', () => {
  it('keeps the path of UTF-8, with or without a BOM', () => {
    expect(keeps([0x61])).toBe(true);
    expect(keeps([0xef, 0xbb, 0xbf, 0x61])).toBe(true);
  });

  it('drops it for Shift_JIS, UTF-16LE and damaged text', () => {
    expect(keeps([0x82, 0xa0])).toBe(false);
    expect(keeps([0xff, 0xfe, 0x61, 0x00])).toBe(false);
    expect(keeps([0xef, 0xbb, 0xbf, 0xff])).toBe(false);
    expect(keeps([0x80, 0xff, 0x00])).toBe(false);
  });
});
