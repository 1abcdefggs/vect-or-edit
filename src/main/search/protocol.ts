// The messages between the host (main process) and the search process. Types only.
import type { SearchRequest } from '../../shared/search';

export interface InitMessage {
  /** The native module of engine-v4; null: no vectors */
  nativePath: string | null;
  resourcesDir: string;
}

export interface ModelSpec {
  /** Registry id, also the folder of the model inside modelFolder */
  id: string;
  modelFolder: string;
  revision?: string;
  spaceId: string;
  dimensions: number;
  maxTokens: number | null;
  prefixes: { query: string; passage: string };
}

export type ModelState = 'ready' | 'not-downloaded' | 'failed';

/** What became of the vectors of a package */
export interface PackageVectors {
  state: 'loaded' | 'unchecked' | 'none' | 'mismatch' | 'failed';
  /** loaded: the model that made them; mismatch: the model they cannot be compared with */
  model?: string;
  dimension?: number;
  spaceId?: string;
}

export interface PackageLoad {
  count: number;
  lexiconId: string;
  sourceNames: Record<string, string>;
  knowledgeVersion?: string;
  vectors: PackageVectors;
}

/** An item of an older format or a user note, without its vector */
export interface PlainItem {
  id: string;
  name: string;
  reading?: string;
  definition?: string;
  synonyms?: string[];
  code?: string;
  category?: string;
  partOfSpeech?: string;
  examples?: string[];
  relations?: Record<string, string[]>;
  proposedRelations?: Record<string, string[]>;
  provenance?: { sourceId: string };
}

/** Unit vectors, refs.length rows of `dimensions` values */
export interface PlainVectors {
  refs: string[];
  data: Float32Array;
  dimensions: number;
}

export interface Requests {
  'check-package': [{ dir: string }, { count: number }];
  /** from: the folder that was checked, when the package was copied since */
  'load-package': [{ slotId: string; name: string; dir: string; from?: string }, PackageLoad];
  'load-items': [{ slotId: string; name: string; items: PlainItem[]; sourceNames: Record<string, string>; vectors: PlainVectors | null }, { count: number }];
  'set-vectors': [{ slotId: string; vectors: PlainVectors | null }, null];
  'drop-checked': [Record<string, never>, null];
  remove: [{ slotId: string }, null];
  'set-model': [{ model: ModelSpec | null }, { model: ModelState; error?: string; packages: Record<string, PackageVectors> }];
  /** A passage (a user note) */
  embed: [{ text: string }, { vector: number[]; modelId: string }];
  search: [{ request: SearchRequest }, import('../../shared/search').SearchAnswer];
}

export type RequestType = keyof Requests;

export interface RequestMessage {
  id: number;
  type: RequestType | 'init';
  payload: any;
}

export interface ReplyError {
  message: string;
  errorCode?: string;
  errorParams?: Record<string, string>;
}

export type ReplyMessage = { id: number } & ({ ok: true; result: unknown } | { ok: false; error: ReplyError });
