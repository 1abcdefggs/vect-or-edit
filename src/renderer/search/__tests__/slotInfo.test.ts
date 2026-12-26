import { describe, expect, it, vi } from 'vitest';

vi.mock('../../core/i18n.js', () => ({ t: (key: string) => key }));
vi.mock('../../core/externalActions.js', () => ({ openExternalUrl: () => {} }));
import { licenseName, noticeBlocks, slotInfoRows, slotState } from '../slotInfo.js';

const BY = 'https://creativecommons.org/licenses/by/4.0';
const wordnet = {
  itemCount: 107535,
  header: { format: 'vect-dictionary', formatVersion: '4.0', domain: null, '@id': 'oewn', label: 'Open English Wordnet', version: '1.0.0', license: BY, distribution: 'shareable' },
  sources: [{ id: 'english-wordnet-2026', label: 'Open English Wordnet', url: 'https://github.com/globalwordnet/english-wordnet', license: BY, citation: 'McCrae et al.', version: '2026' }]
};
const model = { kbModel: 'Xenova/m', kbDimension: 384, modelId: 'Xenova/m', modelDimension: 384, state: 'ok' };
const keys = (rows: { key: string }[]) => rows.map((r) => r.key);

describe('information panel of a dictionary', () => {
  it('names the two versions apart and says license, source, citation and model once', () => {
    const { facts, details } = slotInfoRows(wordnet, { compat: model });
    expect(keys(facts)).toEqual(['kb_info_items', 'kb_info_package_version', 'kb_info_source', 'kb_info_source_version', 'kb_info_citation', 'kb_info_license', 'kb_info_model']);
    expect(facts.find((f) => f.key === 'kb_info_license')).toEqual({ key: 'kb_info_license', value: 'CC BY 4.0', url: BY });
    expect(details.map(([name]) => name)).toEqual(['format', 'formatVersion', '@id', 'distribution', 'source id']);
  });

  it('shows both models when they differ', () => {
    const { facts } = slotInfoRows(wordnet, { compat: { ...model, modelId: 'Xenova/other', state: 'excluded' } });
    expect(keys(facts).slice(-2)).toEqual(['kb_info_file_model', 'kb_info_selected_model']);
  });

  it('keeps every different license, with whose it is', () => {
    const { facts } = slotInfoRows({ ...wordnet, header: { ...wordnet.header, license: 'MIT', label: 'Mine' } }, {});
    expect(facts.filter((f) => f.key === 'kb_info_license').map((f) => f.value)).toEqual(['CC BY 4.0 (Open English Wordnet)', 'MIT (Mine)']);
  });

  it('makes a link of a web address only', () => {
    const { facts } = slotInfoRows({ sources: [{ id: 's', url: 'javascript:alert(1)' }] }, {});
    expect(facts).toEqual([{ key: 'kb_info_source', value: 's' }]);
  });

  it('names Creative Commons licenses and leaves others alone', () => {
    expect(licenseName('https://creativecommons.org/licenses/by-sa/3.0/')).toBe('CC BY-SA 3.0');
    expect(licenseName('https://creativecommons.org/publicdomain/zero/1.0/')).toBe('CC0 1.0');
    expect(licenseName('Apache-2.0')).toBe('Apache-2.0');
  });

  it('tells the state apart: in use, text search only, not usable', () => {
    expect(slotState({ compat: model }, '').key).toBe('kb_info_state_ok');
    expect(slotState({}, '').key).toBe('kb_info_state_ok');
    expect(slotState({ compat: { state: 'excluded' } }, 'why')).toEqual({ kind: 'part', key: 'kb_info_state_text', reason: 'why' });
    expect(slotState({ compat: { state: 'unreadable' } }, 'why').kind).toBe('off');
  });

  it('turns the notice into blocks without losing a word', () => {
    expect(noticeBlocks('# Notices\n\nFirst line\nsecond line\n\n## Attribution\n- Label: X\n- File: `A_b.txt`\n  goes on\n\nEnd #1')).toEqual([
      { type: 'heading', text: 'Notices' },
      { type: 'text', text: 'First line\nsecond line' },
      { type: 'heading', text: 'Attribution' },
      { type: 'list', items: ['Label: X', 'File: A_b.txt goes on'] },
      { type: 'text', text: 'End #1' }
    ]);
  });
});
