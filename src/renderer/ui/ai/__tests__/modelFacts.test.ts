import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REGISTRY } from '../../../../shared/embeddingCatalog';
import { modelFacts } from '../modelFacts.js';

const model = (id: string) => REGISTRY.models.find((m) => m.id === id);
const locale = (name: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../locales', `${name}.json`), 'utf8'));

describe('facts of the embedding model in use', () => {
  it('describes the default model from the registry', () => {
    const facts = modelFacts(model('Xenova/paraphrase-multilingual-MiniLM-L12-v2'), 'ja');
    expect(facts?.descKey).toBe('sidebar_model_desc_multi_light');
    expect(facts?.tags).toEqual([
      { key: 'sidebar_model_tag_language_yes_n', params: { n: 50 } },
      { key: 'sidebar_model_tag_size', params: { mb: 118 } },
      { key: 'ep_dim', params: { n: 384 } },
      { text: 'Apache 2.0', titleKey: 'tip_sidebar_model_license_original' }
    ]);
  });

  it('says when the language of the window is not covered', () => {
    expect(modelFacts(model('Xenova/all-MiniLM-L6-v2'), 'ja')?.tags[0].key).toBe('sidebar_model_tag_language_no');
  });

  it('leaves out what is not known', () => {
    const bare = { languages: [], sizeMB: null, dimensions: null, license: { repo: null, original: null } };
    expect(modelFacts(bare, 'ja')).toEqual({ descKey: 'sidebar_model_desc', tags: [] });
    expect(modelFacts(undefined, 'ja')).toBeNull();
  });

  it('has a text in both languages for every model of the registry', () => {
    for (const name of ['ja', 'en']) {
      const texts = locale(name);
      for (const entry of REGISTRY.models) {
        const facts = modelFacts(entry, name)!;
        const keys = [facts.descKey, ...facts.tags.flatMap((tag) => [tag.key, tag.titleKey])].filter(Boolean) as string[];
        for (const key of keys) expect(texts[key], `${name}: ${key}`).toBeTruthy();
      }
    }
  });
});
