// The check of a search request from the page, and the guideline alerts that the main process adds to the answer.
import type { SearchAnswer, SearchRequest } from '../../shared/search';

const MAX_TEXT = 10000;
const MAX_LIMIT = 50;
// WHY 8192: longer than any embedding in use; a longer list is not a vector
const MAX_VECTOR = 8192;

const clamp = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));
const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isObject = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);

/** The request with its numbers held in bounds; throws when a type is wrong or the selection is too long */
export function checkSearchRequest(input: unknown): SearchRequest {
  const r = input as Partial<SearchRequest>;
  const bad = (what: string): never => {
    throw new TypeError(`search request: ${what}`);
  };
  if (!isObject(input)) bad('not an object');
  if (typeof r.text !== 'string' || r.text.length > MAX_TEXT) bad('text');
  if (typeof r.before !== 'string' || typeof r.after !== 'string') bad('before and after');
  if (!isNumber(r.limit)) bad('limit');
  if (typeof r.useVectors !== 'boolean') bad('useVectors');
  if (r.minSimilarity !== null && !isNumber(r.minSimilarity)) bad('minSimilarity');
  if (!isObject(r.dictionaries)) bad('dictionaries');
  if (r.vector !== undefined && !(Array.isArray(r.vector) && r.vector.length > 0 && r.vector.length <= MAX_VECTOR && r.vector.every(isNumber))) bad('vector');

  const dictionaries: SearchRequest['dictionaries'] = {};
  for (const [id, own] of Object.entries(r.dictionaries!)) {
    if (!isObject(own) || Object.values(own).some((v) => v !== undefined && !isNumber(v))) bad(`dictionary ${id}`);
    dictionaries[id] = {
      ...(own.weight !== undefined ? { weight: clamp(own.weight, 0.1, 10) } : {}),
      ...(own.minSimilarity !== undefined ? { minSimilarity: clamp(own.minSimilarity, 0, 1) } : {}),
      ...(own.limit !== undefined ? { limit: clamp(Math.floor(own.limit), 1, MAX_LIMIT) } : {})
    };
  }
  return {
    text: r.text!,
    before: r.before!.slice(-MAX_TEXT),
    after: r.after!.slice(0, MAX_TEXT),
    limit: clamp(Math.floor(r.limit!), 1, MAX_LIMIT),
    useVectors: r.useVectors!,
    minSimilarity: r.minSimilarity === null ? null : clamp(r.minSimilarity!, 0, 1),
    dictionaries,
    ...(r.vector ? { vector: r.vector } : {})
  };
}

export function guidelineAlerts(profile: any, text: string): SearchAnswer['alerts'] {
  const rules: any[] = Array.isArray(profile?.rules) ? profile.rules : [];
  return rules
    .filter((r) => r?.pattern && typeof r.pattern === 'string' && text.includes(r.pattern))
    .map((r) => ({ severity: r.severity || 'Warning', message: r.message || `Matched rule pattern: ${r.pattern}` }));
}
