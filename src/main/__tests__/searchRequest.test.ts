import { describe, expect, it } from 'vitest';
import { checkSearchRequest, guidelineAlerts } from '../engine/searchRequest';

const ok = { text: 'a', before: '', after: '', limit: 5, useVectors: true, minSimilarity: null, dictionaries: {} };

describe('the check of a search request', () => {
  it('cuts the context and holds the numbers in bounds', () => {
    const r = checkSearchRequest({ ...ok, before: `x${'b'.repeat(10000)}`, after: `${'a'.repeat(10000)}x`, limit: 500, dictionaries: { d: { weight: 100, limit: 0 } } });
    expect(r.before).toBe('b'.repeat(10000));
    expect(r.after).toBe('a'.repeat(10000));
    expect(r.limit).toBe(50);
    expect(r.dictionaries.d).toEqual({ weight: 10, limit: 1 });
  });

  it.each([
    ['nothing', null],
    ['a long selection', { ...ok, text: 'a'.repeat(10001) }],
    ['a limit as text', { ...ok, limit: '5' }],
    ['a weight as text', { ...ok, dictionaries: { d: { weight: '2' } } }],
    ['a vector with text', { ...ok, vector: ['1'] }]
  ])('refuses %s', (_name, input) => {
    expect(() => checkSearchRequest(input)).toThrow(TypeError);
  });

  it('matches the guideline rules that stand in the selection', () => {
    const profile = { rules: [{ pattern: 'ab', message: 'm' }, { pattern: 'zz' }] };
    expect(guidelineAlerts(profile, 'xabx')).toEqual([{ severity: 'Warning', message: 'm' }]);
    expect(guidelineAlerts(null, 'x')).toEqual([]);
  });
});
