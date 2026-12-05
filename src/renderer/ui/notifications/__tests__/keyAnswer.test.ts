import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../core/i18n.js', () => ({ t: (key: string) => key }));

import { keyAnswer } from '../confirmModal';

const press = (key: string, repeat = false) => ({ key, repeat, preventDefault: vi.fn() });

describe('keys on a question', () => {
  it('uses the key up, so it cannot reach the next question', () => {
    const enter = press('Enter');
    expect(keyAnswer(enter, 'ok')).toBe('ok');
    expect(enter.preventDefault).toHaveBeenCalled();
    expect(keyAnswer(press('Escape'), 'ok')).toBeNull();
  });

  it('answers nothing for a held key or without a primary choice', () => {
    expect(keyAnswer(press('Enter', true), 'ok')).toBeUndefined();
    expect(keyAnswer(press('Enter'))).toBeUndefined();
    expect(keyAnswer(press('a'), 'ok')).toBeUndefined();
  });
});
