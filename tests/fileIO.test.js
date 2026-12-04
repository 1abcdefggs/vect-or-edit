import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../src/renderer/core/i18n.js', () => ({ i18n: {} }));

import { saveTextToFile } from '../src/renderer/editor/io/fileIO.js';

describe('saveTextToFile', () => {
  let saveFile;

  beforeEach(() => {
    saveFile = vi.fn(async () => ({ success: true, filePath: 'C:\\docs\\note.md' }));
    globalThis.window = { engineAPI: { saveFile } };
  });

  afterEach(() => {
    delete globalThis.window;
    vi.restoreAllMocks();
  });

  it('passes forceDialog true as the third argument for a Markdown export', async () => {
    await saveTextToFile('hello', 'Document.md', 'md');
    expect(saveFile).toHaveBeenCalledTimes(1);
    expect(saveFile).toHaveBeenCalledWith('hello', 'Document.md', true);
  });

  it('passes forceDialog true as the third argument for a text export', async () => {
    await saveTextToFile('hello', 'Document.txt', 'txt');
    expect(saveFile).toHaveBeenCalledWith('hello', 'Document.txt', true);
  });

  it('returns the result of engineAPI.saveFile', async () => {
    const res = await saveTextToFile('hello', 'Document.md', 'md');
    expect(res).toEqual({ success: true, filePath: 'C:\\docs\\note.md' });
  });

  it('returns a failure result when saveFile rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    saveFile.mockRejectedValueOnce(new Error('boom'));
    const res = await saveTextToFile('hello', 'Document.md', 'md');
    expect(res).toEqual({ success: false, error: 'boom' });
  });
});
