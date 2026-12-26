import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { hasIconToken, splitIconTokens } from '../iconTokens';

const LOCALES = path.resolve(__dirname, '..', '..', 'locales');
const read = (name: string): Record<string, string> =>
  JSON.parse(fs.readFileSync(path.join(LOCALES, `${name}.json`), 'utf8'));

// The names of the tokens in a text, in any order: a translation may turn them around
const tokens = (text: string): string[] => splitIconTokens(text).filter((_, i) => i % 2 === 1).sort();

describe('icon tokens', () => {
  it('splits a text around each token', () => {
    expect(splitIconTokens('a {gear} b')).toEqual(['a ', 'gear', ' b']);
    expect(splitIconTokens('no token')).toEqual(['no token']);
    expect(splitIconTokens('{gear} first {modelIcon} twice')).toEqual(['', 'gear', ' first ', 'modelIcon', ' twice']);
  });

  it('leaves the values of a text alone', () => {
    expect(hasIconToken('{count} of {total}')).toBe(false);
    // The same answer every time: a pattern that remembers its place would alternate
    expect([hasIconToken('{gear}'), hasIconToken('{gear}')]).toEqual([true, true]);
  });

  it('are the same in both languages', () => {
    const ja = read('ja');
    const en = read('en');
    const keys = Object.keys(en).filter((k) => hasIconToken(en[k]) || hasIconToken(ja[k] ?? ''));
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(tokens(ja[key] ?? ''), key).toEqual(tokens(en[key]));
  });
});
