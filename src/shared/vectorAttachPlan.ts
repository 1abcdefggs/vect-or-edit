// Pure planning for attaching vectors to a text-only knowledge file.
// Not wired into main or renderer yet (see docs/vector_attach_design_20261130.md).

export type HeaderEmbedding = {
  dimension?: number;
  embedding?: { model?: string; pooling?: string; template?: string };
};

export type ActiveModel = { id: string; dimensions: number; pooling: string; template: string };

export type AttachPlan =
  | { ok: true }
  | { ok: false; reason: 'missing_embedding_header' | 'dimension_mismatch' | 'model_mismatch' };

/** Decides whether a file may be embedded with the active model. Never guesses a missing value. */
export function planVectorAttach(header: HeaderEmbedding, model: ActiveModel): AttachPlan {
  const emb = header.embedding;
  if (!emb || typeof header.dimension !== 'number' || !emb.model) {
    return { ok: false, reason: 'missing_embedding_header' };
  }
  if (header.dimension !== model.dimensions) {
    return { ok: false, reason: 'dimension_mismatch' };
  }
  if (emb.model !== model.id || emb.pooling !== model.pooling || emb.template !== model.template) {
    return { ok: false, reason: 'model_mismatch' };
  }
  return { ok: true };
}

/** FNV-1a 32-bit hash of the text; cheap and stable, used only to detect change. */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export type CacheEntry = { conceptId: string; hash: string; vector: number[] };

/** Returns the concept ids whose cache entry is missing or was made from different text. */
export function staleConceptIds(
  items: { id: string; text: string }[],
  cache: CacheEntry[]
): string[] {
  const byId = new Map(cache.map((e) => [e.conceptId, e.hash] as const));
  return items
    .filter((it) => byId.get(it.id) !== textHash(it.text))
    .map((it) => it.id);
}
