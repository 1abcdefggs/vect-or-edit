/**
 * Passphrase-encrypted API key backup file (format `vect-api-keys`, version 1). Pure Node crypto, no Electron:
 * scrypt derives a 256-bit key from the passphrase and a random salt; AES-256-GCM encrypts the keys as one JSON
 * object. A wrong passphrase and a changed file both fail on the GCM tag, so the two cannot be told apart.
 */
import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCb, type ScryptOptions } from 'node:crypto';

export const BACKUP_FORMAT = 'vect-api-keys';
export const BACKUP_VERSION = 1;
export const BACKUP_FILE_NAME = 'vect-api-keys.enc.json';
export const MIN_PASSPHRASE_LENGTH = 16;

/** scrypt cost written into new files. N=2^17, r=8 uses 128 MiB per derivation. */
const KDF_WRITE = { name: 'scrypt', N: 2 ** 17, r: 8, p: 1 } as const;
/** Bounds accepted when reading, so a crafted file cannot ask for unbounded memory or time. */
const KDF_READ_LIMITS = { minN: 2 ** 14, maxN: 2 ** 17, r: 8, maxP: 1 };
/** Node's default scrypt memory limit (32 MiB) is below 128 * N * r for N=2^17; this is a code constant, not a setting. */
const SCRYPT_MAXMEM = 256 * 1024 * 1024;
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
/** Longest key value accepted on restore (provider keys are far shorter). */
const MAX_KEY_LENGTH = 1024;

export type KeyBundle = Record<string, string>;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  kdf: { name: 'scrypt'; N: number; r: number; p: number };
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

/** Why a file could not be read. `decrypt` covers both a wrong passphrase and a changed file. */
export type BackupReadError = 'format' | 'decrypt';

export class BackupFormatError extends Error {
  constructor(readonly code: BackupReadError) {
    super(code);
  }
}

function deriveKey(passphrase: string, salt: Buffer, kdf: BackupFile['kdf']): Promise<Buffer> {
  const options: ScryptOptions = { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: SCRYPT_MAXMEM };
  return new Promise((resolve, reject) => {
    scryptCb(passphrase.normalize('NFC'), salt, KEY_LENGTH, options, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export function isPassphraseLongEnough(passphrase: unknown): passphrase is string {
  return typeof passphrase === 'string' && [...passphrase].length >= MIN_PASSPHRASE_LENGTH;
}

export async function encryptKeyBundle(keys: KeyBundle, passphrase: string): Promise<BackupFile> {
  const salt = randomBytes(SALT_LENGTH);
  const iv = randomBytes(IV_LENGTH);
  const kdf = { ...KDF_WRITE };
  const key = await deriveKey(passphrase, salt, kdf);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LENGTH });
  const data = Buffer.concat([cipher.update(JSON.stringify(keys), 'utf8'), cipher.final()]);
  key.fill(0);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    kdf,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
}

function base64Field(value: unknown, length?: number): Buffer {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new BackupFormatError('format');
  const buf = Buffer.from(value, 'base64');
  if (length !== undefined && buf.length !== length) throw new BackupFormatError('format');
  return buf;
}

function parseKdf(value: unknown): BackupFile['kdf'] {
  const kdf = value as Partial<BackupFile['kdf']> | null;
  if (!kdf || kdf.name !== 'scrypt') throw new BackupFormatError('format');
  const { N, r, p } = kdf;
  const isPowerOfTwo = typeof N === 'number' && Number.isInteger(N) && N > 1 && (N & (N - 1)) === 0;
  if (!isPowerOfTwo || N < KDF_READ_LIMITS.minN || N > KDF_READ_LIMITS.maxN) throw new BackupFormatError('format');
  if (r !== KDF_READ_LIMITS.r || typeof p !== 'number' || !Number.isInteger(p) || p < 1 || p > KDF_READ_LIMITS.maxP) {
    throw new BackupFormatError('format');
  }
  return { name: 'scrypt', N, r, p };
}

/** Reads the file text and returns the keys. Throws BackupFormatError. Values that are not non-empty strings are dropped. */
export async function decryptKeyBundle(text: string, passphrase: string): Promise<KeyBundle> {
  let file: Partial<BackupFile>;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BackupFormatError('format');
  }
  if (!file || typeof file !== 'object' || file.format !== BACKUP_FORMAT || file.version !== BACKUP_VERSION) {
    throw new BackupFormatError('format');
  }
  const kdf = parseKdf(file.kdf);
  const salt = base64Field(file.salt, SALT_LENGTH);
  const iv = base64Field(file.iv, IV_LENGTH);
  const tag = base64Field(file.tag, TAG_LENGTH);
  const data = base64Field(file.data);

  const key = await deriveKey(passphrase, salt, kdf);
  let plain: string;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LENGTH });
    decipher.setAuthTag(tag);
    plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    throw new BackupFormatError('decrypt');
  } finally {
    key.fill(0);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(plain);
  } catch {
    throw new BackupFormatError('format');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new BackupFormatError('format');
  const keys: KeyBundle = {};
  for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof value === 'string' && value.trim() && value.length <= MAX_KEY_LENGTH) keys[name] = value.trim();
  }
  return keys;
}
