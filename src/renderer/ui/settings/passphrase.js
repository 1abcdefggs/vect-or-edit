/**
 * Passphrase helpers for the API key backup: a random passphrase and a strength estimate.
 * The main process enforces the same minimum length (src/main/ai/apiKeyBackupFormat.ts).
 */

export const MIN_PASSPHRASE_LENGTH = 16;
/** Letters and digits without look-alikes (0/O, 1/l/I), so a written-down passphrase can be typed back. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const GENERATED_LENGTH = 24;
/** Bits from which a passphrase counts as fair and strong. */
const FAIR_BITS = 60;
const STRONG_BITS = 90;

/** 24 characters from 56 symbols: about 139 bits. Rejection sampling keeps every symbol equally likely. */
export function generatePassphrase(random = (buf) => crypto.getRandomValues(buf)) {
  const limit = 256 - (256 % ALPHABET.length);
  const out = [];
  while (out.length < GENERATED_LENGTH) {
    for (const byte of random(new Uint8Array(GENERATED_LENGTH * 2))) {
      if (byte < limit && out.length < GENERATED_LENGTH) out.push(ALPHABET[byte % ALPHABET.length]);
    }
  }
  // Groups of four are easier to copy by hand; the hyphens add no strength and are part of the passphrase
  return out.join('').match(/.{4}/g).join('-');
}

/**
 * A rough upper estimate: length times the bits of the character classes used. Repeats and words are not detected,
 * so the label is a guide only; the length rule is the hard check.
 * @returns {{ level: 'short' | 'weak' | 'fair' | 'strong', bits: number }}
 */
export function passphraseStrength(passphrase) {
  const chars = [...(passphrase || '')];
  let pool = 0;
  if (chars.some((c) => /[a-z]/.test(c))) pool += 26;
  if (chars.some((c) => /[A-Z]/.test(c))) pool += 26;
  if (chars.some((c) => /[0-9]/.test(c))) pool += 10;
  if (chars.some((c) => /[\x20-\x7e]/.test(c) && !/[A-Za-z0-9]/.test(c))) pool += 33;
  if (chars.some((c) => c > '\x7e')) pool += 100;
  // A run of one character adds almost nothing: count distinct characters, not the length, past the first repeat
  const effective = Math.min(chars.length, new Set(chars).size * 2);
  const bits = pool > 0 ? Math.round(effective * Math.log2(pool)) : 0;
  if (chars.length < MIN_PASSPHRASE_LENGTH) return { level: 'short', bits };
  if (bits < FAIR_BITS) return { level: 'weak', bits };
  if (bits < STRONG_BITS) return { level: 'fair', bits };
  return { level: 'strong', bits };
}
