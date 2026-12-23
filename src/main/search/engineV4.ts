// The native module of engine-v4 (vect-or-engine, engine-v4/crates/vect-engine-napi): the part of it that is used here.
import { createRequire } from 'node:module';

export interface Fingerprint {
  revision: string;
  pooling: string;
  normalize: boolean;
  metric: string;
  prefix: string;
  dim: number;
  dtype: string;
}
export interface SpaceInfo {
  space: string;
  model: { id: string; hfId?: string; revision: string };
  dimensions: number;
  runDtype: string;
  storageDtype: string;
  pooling: string;
  normalize: boolean;
  metric: string;
  roles: { query: string; passage: string };
  textTemplate: { id: string; version: string };
}
export interface SpaceHits {
  hits: { ref: string; sim: number }[];
  refs: (number | null)[];
  mean: number;
  sd: number;
  count: number;
}
export interface Engine {
  openPackage(dir: string): Promise<unknown>;
  spaces(dir: string): Promise<SpaceInfo[]>;
  loadVectors(dir: string, spaceId: string): Promise<number>;
  addSpace(space: SpaceInfo, refs: string[], data: Float32Array): Promise<number>;
  // WHY optional: a module built before these two still searches, without them
  /** Replaces the given rows by their weighted sums with the rows they are linked to */
  mixRows?(spaceId: string, refs: string[], mix: { start: Uint32Array; to: Uint32Array; weight: Float32Array }): Promise<number>;
  rowVectors?(spaceId: string, refs: string[]): (Float32Array | null)[] | Promise<(Float32Array | null)[]>;
  searchSpace(spaceId: string, query: { fingerprint: Fingerprint; vectors: Float32Array[] }, opts: { topK: number; refs?: string[] }): Promise<SpaceHits[]>;
}
export type EngineFactory = () => Engine;

/** The path comes from the host. Null when it cannot be loaded; the search then works without vectors */
export function loadEngineV4(nativePath: string | null): EngineFactory | null {
  if (!nativePath) {
    console.warn('[Search] engine-v4 was not found: searching without vectors');
    return null;
  }
  try {
    const native = createRequire(import.meta.url)(nativePath);
    return () => new native.Engine() as Engine;
  } catch (err: any) {
    console.warn(`[Search] engine-v4 cannot be loaded, searching without vectors: ${err?.message || err}`);
    return null;
  }
}
