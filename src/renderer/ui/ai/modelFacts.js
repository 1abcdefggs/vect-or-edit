/**
 * What the right panel says about the embedding model in use: one line and a few tags, all from the model registry
 * (src/shared/embeddingRegistry.json). A value the registry does not know gives no tag.
 */

// The same limit as the picker's "many languages" group (SCOPE_GROUPS in embeddingCatalog.ts): from 10 languages on
const MULTILINGUAL_FROM = 10;
// WHY 150: the small models (about 20 to 130 MB) are under it, the next ones start near 280 MB
const LIGHT_MAX_MB = 150;

/** The texts as locale keys with their values; null for a model that is not in the registry */
export function modelFacts(model, language) {
  if (!model) return null;
  const count = model.languages?.length ?? 0;
  const multilingual = count >= MULTILINGUAL_FROM;
  const light = !!model.sizeMB && model.sizeMB <= LIGHT_MAX_MB;
  const tags = [];
  if (count) {
    const known = model.languages.includes(language);
    tags.push({ key: `sidebar_model_tag_language_${known ? 'yes' : 'no'}${count > 1 ? '_n' : ''}`, params: { n: count } });
  }
  if (model.sizeMB) tags.push({ key: 'sidebar_model_tag_size', params: { mb: model.sizeMB } });
  if (model.dimensions) tags.push({ key: 'ep_dim', params: { n: model.dimensions } });
  const license = model.license?.repo || model.license?.original;
  if (license) {
    tags.push({
      // "Apache-2.0" is the registry's identifier; people write it with a space
      text: license.replace(/-(?=\d)/, ' '),
      // WHY said: the repository the files come from states no license, only the model it was made from does
      titleKey: model.license.repo ? 'ep_col_license' : 'tip_sidebar_model_license_original'
    });
  }
  return { descKey: `sidebar_model_desc${multilingual ? '_multi' : ''}${light ? '_light' : ''}`, tags };
}
