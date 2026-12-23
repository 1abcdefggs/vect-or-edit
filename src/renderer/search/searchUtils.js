// Schema-Agnostic Title & Code Resolvers (International Standard)
export function resolveItemTitle(r) {
  let title = r.title || r.name || r.label || r.prefLabel || r.term || r.text;
  if (!title && r.metadata) title = r.metadata.title || r.metadata.name || r.metadata.label || r.metadata.prefLabel;
  
  if (!title) {
    const code = resolveItemCode(r);
    for (const [k, v] of Object.entries(r)) {
      if (typeof v === 'string' && v !== code && k !== 'code' && k !== 'id') {
        title = v;
        break;
      }
    }
  }
  return title || '';
}

export function resolveItemCode(r) {
  return r.code || r.id || r.key || r['@id'] || r.metadata?.code || r.metadata?.id || '';
}

/** The number a search result shows, 0-1: the probability of a sense, the similarity of a similar word; else none */
export function shownScore(r) {
  const value = r.kind === 'sense' ? r.probability : r.kind === 'similar' ? r.score : null;
  return typeof value === 'number' ? value : null;
}

/**
 * A 0-1 score as a percentage with the given decimals.
 * WHY "<": a score above zero must not read as zero, which looks like an error
 */
export function percentText(score, digits = 0) {
  const smallest = 10 ** -digits;
  const percent = score * 100;
  // Whole percents say "<1%" for everything under 1%; with decimals only what would round to zero needs it
  const belowSmallest = score > 0 && (digits === 0 ? percent < smallest : Number(percent.toFixed(digits)) === 0);
  return belowSmallest ? `<${smallest.toFixed(digits)}%` : `${percent.toFixed(digits)}%`;
}
