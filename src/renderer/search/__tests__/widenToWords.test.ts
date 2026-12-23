import { describe, expect, it } from 'vitest';
import { widenToWords } from '../../../shared/words';

/** The text a selection of `part` inside `text` is widened to */
const widened = (text: string, part: string): string => {
  const start = text.indexOf(part);
  const { start: from, end: to } = widenToWords(text, start, start + part.length);
  return text.slice(from, to);
};

describe('widenToWords', () => {
  it('widens to the whole word, also over an apostrophe', () => {
    expect(widened('the patient doesn\u2019t know', 'oesn')).toBe('doesn\u2019t');
    expect(widened('take 100 tablets', '10')).toBe('100');
  });

  it('does not cross a hyphen or a change between letters and digits', () => {
    expect(widened('take 10mg daily', 'mg')).toBe('mg');
    expect(widened('a non-diabetic patient', 'diabetic')).toBe('diabetic');
    expect(widened('a non-diabetic patient', 'diabe')).toBe('diabetic');
  });

  it('does not widen inside half-width katakana', () => {
    const text = '\uff83\uff9e\uff70\uff80\uff8d\uff9e\uff70\uff7d';
    expect(widened(text, text.slice(0, 4))).toBe(text.slice(0, 4));
  });

  it('keeps a combining mark with its letter', () => {
    expect(widened('a cafe\u0301 table', 'caf')).toBe('cafe\u0301');
    expect(widened('a re\u0301sume\u0301 here', 'sum')).toBe('re\u0301sume\u0301');
  });
});
