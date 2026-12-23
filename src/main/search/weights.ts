// Weights of the ranking formula, fitted on natural text (conditional logit, one optimum).
// Similarities count in standard deviations (z), so one set serves every embedding model.

/** WHY: fitted for a word the dictionary has, with a vector */
export const SENSE_WEIGHTS = {
  order: 0.84,
  partOfSpeech: 0.98,
  ownSentence: 0.78,
  ownDocument: 0.25,
  taxonomy: 0.2,
  relations: 0.32,
  links: 0.13,
  inflected: 0.65,
  capital: 0.4,
  /** For a model that was not measured; a measured one has its own (ranking-models.json) */
  similarity: 0.75,
};

/** WHY a second fit: without a vector the other signals must carry its share */
export const SENSE_WEIGHTS_NO_VECTOR = {
  order: 1.1,
  partOfSpeech: 1.03,
  ownSentence: 1.02,
  ownDocument: 0.25,
  taxonomy: 0.3,
  relations: 0.39,
  links: 0.27,
  inflected: 0.48,
  capital: 0.73,
};

/** WHY its own fit: for words found inside a longer selection, the share of the selection they cover counts most */
export const NAMED_WEIGHTS = { covered: 8.44, similarity: 0.4, meaning: 0.57 };

/** WHY 2: without a threshold of the user, a concept counts as similar this many standard deviations above the mean */
export const AUTO_MIN_Z = 2;
