import { describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT, BackupFormatError, decryptKeyBundle, encryptKeyBundle, isPassphraseLongEnough, MIN_PASSPHRASE_LENGTH
} from '../ai/apiKeyBackupFormat';

const PASS = 'correct horse battery staple';
const KEYS = { gemini: 'AIzaSy-test-key', claude: 'sk-ant-api03-test' };

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(BackupFormatError);
  await promise.catch((error: BackupFormatError) => expect(error.code).toBe(code));
}

describe('API key backup file format', () => {
  it('round trips the keys with the right passphrase', async () => {
    const file = await encryptKeyBundle(KEYS, PASS);
    expect(file.format).toBe(BACKUP_FORMAT);
    expect(file.kdf).toEqual({ name: 'scrypt', N: 2 ** 17, r: 8, p: 1 });
    expect(await decryptKeyBundle(JSON.stringify(file), PASS)).toEqual(KEYS);
  });

  it('holds no key text in the file', async () => {
    const text = JSON.stringify(await encryptKeyBundle(KEYS, PASS));
    for (const value of Object.values(KEYS)) expect(text).not.toContain(value);
    expect(text).not.toContain('gemini');
  });

  it('uses a new salt and IV for each file', async () => {
    const a = await encryptKeyBundle(KEYS, PASS);
    const b = await encryptKeyBundle(KEYS, PASS);
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.data).not.toBe(b.data);
  });

  it('fails with a wrong passphrase', async () => {
    const file = await encryptKeyBundle(KEYS, PASS);
    await expectCode(decryptKeyBundle(JSON.stringify(file), `${PASS}!`), 'decrypt');
  });

  it('fails when the data was changed', async () => {
    const file = await encryptKeyBundle(KEYS, PASS);
    const data = Buffer.from(file.data, 'base64');
    data[0] ^= 1;
    await expectCode(decryptKeyBundle(JSON.stringify({ ...file, data: data.toString('base64') }), PASS), 'decrypt');
  });

  it('rejects other files and out-of-range cost before deriving', async () => {
    const file = await encryptKeyBundle(KEYS, PASS);
    await expectCode(decryptKeyBundle('not json', PASS), 'format');
    await expectCode(decryptKeyBundle(JSON.stringify({ ...file, format: 'other' }), PASS), 'format');
    await expectCode(decryptKeyBundle(JSON.stringify({ ...file, version: 2 }), PASS), 'format');
    await expectCode(decryptKeyBundle(JSON.stringify({ ...file, kdf: { ...file.kdf, N: 2 ** 20 } }), PASS), 'format');
    await expectCode(decryptKeyBundle(JSON.stringify({ ...file, kdf: { ...file.kdf, N: 3000 } }), PASS), 'format');
    await expectCode(decryptKeyBundle(JSON.stringify({ ...file, salt: 'AAAA' }), PASS), 'format');
  });

  it('drops empty and non-string values', async () => {
    const file = await encryptKeyBundle({ gemini: 'k', openai: '  ' } as Record<string, string>, PASS);
    expect(await decryptKeyBundle(JSON.stringify(file), PASS)).toEqual({ gemini: 'k' });
  });

  it('counts passphrase length in characters', () => {
    expect(isPassphraseLongEnough('a'.repeat(MIN_PASSPHRASE_LENGTH))).toBe(true);
    expect(isPassphraseLongEnough('a'.repeat(MIN_PASSPHRASE_LENGTH - 1))).toBe(false);
    expect(isPassphraseLongEnough('\u3042'.repeat(MIN_PASSPHRASE_LENGTH))).toBe(true);
    expect(isPassphraseLongEnough(undefined)).toBe(false);
  });
});
