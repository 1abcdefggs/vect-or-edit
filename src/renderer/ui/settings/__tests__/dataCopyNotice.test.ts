import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('../../../core/i18n', () => ({
  t: (key: string, p?: Record<string, string>) => `${key}|${p?.attempts ?? ''}|${p?.error ?? ''}`,
}));

import { showDataCopyNotice, showKeysNotCopiedNotice } from '../dataCopyNotice';

const el = () => ({ hidden: true, textContent: '' }) as unknown as HTMLElement;

describe('data copy notice', () => {
  it('is shown when attempts reach the limit, with the last error', () => {
    const box = el();
    showDataCopyNotice(box, { attempts: 3, lastError: 'disk full', limit: 3 });
    expect(box.hidden).toBe(false);
    expect(box.textContent).toBe('setup_data_root_copy_failed|3|disk full');
  });
  it('is hidden below the limit, without data, and without an element', () => {
    const box = el();
    showDataCopyNotice(box, { attempts: 2, lastError: 'x', limit: 3 });
    expect(box.hidden).toBe(true);
    expect(box.textContent).toBe('');
    showDataCopyNotice(box, null);
    expect(box.hidden).toBe(true);
    expect(() => showDataCopyNotice(null, null)).not.toThrow();
  });
  it('has its text in both locale files and the element in the settings page', () => {
    const dir = path.resolve(__dirname, '../../../locales');
    for (const lang of ['en', 'ja']) {
      const json = JSON.parse(fs.readFileSync(path.join(dir, `${lang}.json`), 'utf-8'));
      expect(json.setup_data_root_copy_failed).toContain('{attempts}');
    }
    const html = fs.readFileSync(path.resolve(__dirname, '../../../components/settingsModal.html'), 'utf-8');
    expect(html).toContain('id="settingsDataRootCopyFailed"');
  });
  it('keys notice is shown only when needed and has text in both locales and an element', () => {
    const box = el();
    showKeysNotCopiedNotice(box, true);
    expect(box.hidden).toBe(false);
    expect(box.textContent).toContain('setup_data_root_keys_not_copied');
    showKeysNotCopiedNotice(box, false);
    expect(box.hidden).toBe(true);
    expect(box.textContent).toBe('');
    expect(() => showKeysNotCopiedNotice(null, true)).not.toThrow();
    const dir = path.resolve(__dirname, '../../../locales');
    for (const lang of ['en', 'ja']) {
      expect(JSON.parse(fs.readFileSync(path.join(dir, `${lang}.json`), 'utf-8')).setup_data_root_keys_not_copied).toBeTruthy();
    }
    const html = fs.readFileSync(path.resolve(__dirname, '../../../components/settingsModal.html'), 'utf-8');
    expect(html).toContain('id="settingsDataRootKeysNotCopied"');
  });
});
