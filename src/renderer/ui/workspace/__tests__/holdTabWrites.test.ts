import { describe, it, expect, vi } from 'vitest';
import { commitTabToFile, holdTabWrites } from '../../../editor/io/tabCommit.js';

describe('holdTabWrites', () => {
  it('delays a save until released, then writes to the new path', async () => {
    const tab = { id: 'held', filePath: 'old.md', isDirty: true, model: { getValue: () => 'text' } };
    const saveFile = vi.fn(async (_content: string, target: string) => ({ success: true, filePath: target }));
    const release = await holdTabWrites();
    const write = commitTabToFile(tab, { saveFile } as any);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(saveFile).not.toHaveBeenCalled();
    tab.filePath = 'new.md';
    release();
    expect(await write).toEqual({ ok: true, filePath: 'new.md' });
    expect(saveFile).toHaveBeenCalledWith('text', 'new.md', false);
  });
});
