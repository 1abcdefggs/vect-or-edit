import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../src/renderer/core/i18n.js', () => ({ i18n: {} }));

import { saveTextToFile } from '../src/renderer/editor/io/fileIO.js';

describe('saveTextToFile', () => {
  let exportFile;

  beforeEach(() => {
    exportFile = vi.fn(async () => ({ success: true, filePath: 'C:\\docs\\note.md' }));
    globalThis.window = { engineAPI: { exportFile } };
  });

  afterEach(() => {
    delete globalThis.window;
    vi.restoreAllMocks();
  });

  it('sends a Markdown export to exportFile, which always asks for the place', async () => {
    await saveTextToFile('hello', 'Document.md', 'md');
    expect(exportFile).toHaveBeenCalledTimes(1);
    expect(exportFile).toHaveBeenCalledWith('hello', 'Document.md');
  });

  it('sends a text export to exportFile', async () => {
    await saveTextToFile('hello', 'Document.txt', 'txt');
    expect(exportFile).toHaveBeenCalledWith('hello', 'Document.txt');
  });

  it('returns the result of engineAPI.exportFile', async () => {
    const res = await saveTextToFile('hello', 'Document.md', 'md');
    expect(res).toEqual({ success: true, filePath: 'C:\\docs\\note.md' });
  });

  it('returns a failure result when exportFile rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    exportFile.mockRejectedValueOnce(new Error('boom'));
    const res = await saveTextToFile('hello', 'Document.md', 'md');
    expect(res).toEqual({ success: false, error: 'boom' });
  });
});
