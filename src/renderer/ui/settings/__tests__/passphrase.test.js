import { describe, expect, it } from 'vitest';
import { webcrypto } from 'node:crypto';
import { generatePassphrase, MIN_PASSPHRASE_LENGTH, passphraseStrength } from '../passphrase.js';

const random = (buf) => webcrypto.getRandomValues(buf);

describe('passphrase helpers', () => {
  it('generates 24 characters in groups of four from the plain alphabet', () => {
    const value = generatePassphrase(random);
    expect(value).toMatch(/^[A-HJ-NP-Za-km-z2-9]{4}(-[A-HJ-NP-Za-km-z2-9]{4}){5}$/);
    expect(generatePassphrase(random)).not.toBe(value);
  });

  it('skips bytes above the even range', () => {
    // 255 is rejected (limit 224 for 56 symbols); 0 maps to the first symbol
    const bytes = (buf) => buf.map((_, i) => (i % 2 ? 255 : 0));
    expect(generatePassphrase(bytes)).toBe('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA');
  });

  it('rates a generated passphrase strong', () => {
    expect(passphraseStrength(generatePassphrase(random)).level).toBe('strong');
  });

  it('rates short, repeated and plain passphrases', () => {
    expect(passphraseStrength('a'.repeat(MIN_PASSPHRASE_LENGTH - 1)).level).toBe('short');
    expect(passphraseStrength('a'.repeat(MIN_PASSPHRASE_LENGTH)).level).toBe('weak');
    expect(passphraseStrength('abcdefghijklmnop').level).toBe('fair');
    expect(passphraseStrength('').level).toBe('short');
  });
});
