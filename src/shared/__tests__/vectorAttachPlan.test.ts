import { describe, expect, it } from 'vitest';
import { planVectorAttach, staleConceptIds, textHash } from '../vectorAttachPlan';

const model = { id: 'e5-small', dimensions: 384, pooling: 'mean', template: 'passage: {text}' };
const okHeader = { dimension: 384, embedding: { model: 'e5-small', pooling: 'mean', template: 'passage: {text}' } };

describe('planVectorAttach', () => {
  it('allows a header that matches the active model', () => {
    expect(planVectorAttach(okHeader, model)).toEqual({ ok: true });
  });

  it('stops when the embedding header is missing (case D)', () => {
    expect(planVectorAttach({ dimension: 384 }, model)).toEqual({ ok: false, reason: 'missing_embedding_header' });
  });

  it('stops on dimension mismatch (case A)', () => {
    expect(planVectorAttach({ ...okHeader, dimension: 768 }, model)).toEqual({ ok: false, reason: 'dimension_mismatch' });
  });

  it('stops when the template differs', () => {
    const h = { ...okHeader, embedding: { ...okHeader.embedding, template: 'query: {text}' } };
    expect(planVectorAttach(h, model)).toEqual({ ok: false, reason: 'model_mismatch' });
  });
});

describe('staleConceptIds', () => {
  it('marks a changed text as stale and keeps unchanged ones (case B)', () => {
    const items = [
      { id: 'rain', text: 'Water falling from clouds.' },
      { id: 'snow', text: 'Frozen water flakes.' }
    ];
    const cache = [
      { conceptId: 'rain', hash: textHash('Water falling from clouds.'), vector: [0] },
      { conceptId: 'snow', hash: textHash('Old snow text.'), vector: [0] }
    ];
    expect(staleConceptIds(items, cache)).toEqual(['snow']);
  });

  it('marks everything stale when there is no cache', () => {
    expect(staleConceptIds([{ id: 'rain', text: 'x' }], [])).toEqual(['rain']);
  });
});
