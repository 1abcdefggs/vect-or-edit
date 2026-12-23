/** What the page, the main process and the search process send each other about one search. */
// WHY type only: the layers are defined by the ranking; shared code takes no code from the main side
import type { Layer } from '../main/search/searchCore';

export type { Layer };

export interface SearchRequest {
  /** The selection, and up to 10,000 characters of the document on each side */
  text: string;
  before: string;
  after: string;
  /** Results per list */
  limit: number;
  /** The Embedding switch */
  useVectors: boolean;
  /** The user's threshold (0-1) for every dictionary; null: automatic */
  minSimilarity: number | null;
  /** By slot id */
  dictionaries: Record<string, { weight?: number; minSimilarity?: number; limit?: number }>;
  /** A vector made elsewhere (LLM as embedding source); used when its length fits */
  vector?: number[];
}

export interface SearchItem {
  slotId: string;
  id: string;
  kind: 'sense' | 'named' | 'partial' | 'similar';
  /** The word that matched */
  name: string;
  reading: string;
  definition: string;
  synonyms: string[];
  code: string;
  category: string;
  partOfSpeech?: string;
  examples?: string[];
  relations?: Record<string, string[]>;
  proposedRelations?: Record<string, string[]>;
  provenance?: { sourceId: string };
  /** Raw similarity 0-1 */
  score: number | null;
  /** Of the senses of one word */
  probability: number | null;
  breakdown: {
    layers: Partial<Record<Layer, number>>;
    similarity: number | null;
    weight: number;
    layerWeights: Partial<Record<Layer, number>>;
    rankBefore: number;
    rankAfter: number;
    margin: number | null;
    dictionary: string;
    source: string | null;
  };
}

export interface SearchAnswer {
  kind: 'word' | 'text' | 'none';
  words: SearchItem[];
  similar: SearchItem[];
  /** Why there are no vector results, for the hint in the list */
  vectors: 'used' | 'off' | 'not-ready' | 'no-dictionary' | 'no-engine';
  /** Guideline rules whose pattern stands in the selection */
  alerts: { severity: string; message: string }[];
  tookMs: number;
  /** A newer request came in; the lists are empty */
  superseded?: true;
}

export type SearchResponse = ({ success: true } & SearchAnswer) | { success: false; error: string };
