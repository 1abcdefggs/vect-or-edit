/**
 * Vectors of a dictionary in the v3 separate-vectors shape: the JSON names embedding profiles and per-concept row
 * references, the matrices are in kb_<domain>.safetensors next to the JSON
 * (vect-or-generate/schemas/knowledge_base.schema.v3-separate-vectors.json, schemaVersion "3.0-separate-vectors").
 * Anything that does not match (file missing, unreadable, wrong dtype or shape, row out of range) gives null with a
 * console warning, so the dictionary loads text-only instead of failing. Node fs only.
 */
import path from 'node:path';
import fsPromises from 'node:fs/promises';

/** The rows of one embedding profile, ready for normalizeKbPayload */
export interface KbVectorTable {
  profileId: string;
  dimension: number;
  rowCount: number;
  /** Row-major, rowCount * dimension */
  data: Float32Array;
}

/** True for a payload in the v3 separate-vectors shape (its schema requires embeddingProfiles) */
export function isSeparateVectorsPayload(payload: any): boolean {
  return Boolean(payload && !Array.isArray(payload) && isV3SchemaVersion(payload.schemaVersion) && Array.isArray(payload.embeddingProfiles));
}

/** schemaVersion of v3 ("3.0", "3.0-separate-vectors", and the earlier draft values such as "3.0-draft") */
export function isV3SchemaVersion(v: unknown): boolean {
  return typeof v === 'string' && /^3(\.|-|$)/.test(v);
}

/** Path of the matrix file of a separate-vectors dictionary: kb_<domain>.safetensors in the folder of the JSON */
export function safetensorsPathFor(jsonPath: string, payload: any): string | null {
  const domain = payload?.domain;
  if (typeof domain !== 'string' || !domain || /[\\/]/.test(domain)) return null;
  return path.join(path.dirname(jsonPath), `kb_${domain}.safetensors`);
}

/**
 * Reads one F32 matrix [rows, columns] from a safetensors buffer (8-byte little-endian header length, JSON header,
 * then the data; data_offsets count from the end of the header). Throws with the reason when it does not fit.
 */
export function readSafetensorsMatrix(buf: Buffer, tensorKey: string): { rows: number; cols: number; data: Float32Array } {
  if (buf.length < 8) throw new Error('file too small');
  const headerLen = buf.readBigUInt64LE(0);
  if (headerLen > BigInt(buf.length - 8)) throw new Error('header length beyond the end of the file');
  const dataStart = 8 + Number(headerLen);
  const header = JSON.parse(buf.subarray(8, dataStart).toString('utf-8'));
  const t = header?.[tensorKey];
  if (!t) throw new Error(`no tensor "${tensorKey}"`);
  if (t.dtype !== 'F32') throw new Error(`tensor "${tensorKey}" has dtype ${t.dtype}, only F32 is read`);
  const shape = t.shape;
  if (!Array.isArray(shape) || shape.length !== 2 || !shape.every((n: any) => Number.isInteger(n) && n >= 0)) {
    throw new Error(`tensor "${tensorKey}" is not a 2-D matrix`);
  }
  const [rows, cols] = shape as [number, number];
  const [begin, end] = Array.isArray(t.data_offsets) ? t.data_offsets : [];
  if (!Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end < begin || end - begin !== rows * cols * 4 || dataStart + end > buf.length) {
    throw new Error(`tensor "${tensorKey}" data offsets do not match its shape or the file size`);
  }
  const data = new Float32Array(rows * cols);
  for (let i = 0; i < data.length; i++) data[i] = buf.readFloatLE(dataStart + begin + i * 4);
  return { rows, cols, data };
}

/**
 * Loads the vectors of the first embedding profile that matches its tensor; null (text-only) when none does.
 * Checks per profile: the tensor exists as F32 [rows, dimension], and every row reference of that profile is a unique
 * row inside the matrix.
 */
export async function loadSeparateVectors(jsonPath: string, payload: any): Promise<KbVectorTable | null> {
  if (!isSeparateVectorsPayload(payload)) return null;
  const name = path.basename(jsonPath);
  const stPath = safetensorsPathFor(jsonPath, payload);
  if (!stPath) {
    console.warn(`[App] ${name}: no usable domain to find the vector file; loaded text-only`);
    return null;
  }
  let buf: Buffer;
  try {
    buf = await fsPromises.readFile(stPath);
  } catch {
    console.warn(`[App] ${name}: vector file ${path.basename(stPath)} not found or unreadable; loaded text-only`);
    return null;
  }
  const concepts: any[] = Array.isArray(payload.concepts) ? payload.concepts : [];
  for (const profile of payload.embeddingProfiles as any[]) {
    const profileId = profile?.profileId;
    try {
      if (typeof profileId !== 'string' || typeof profile.tensorKey !== 'string') throw new Error('profile without profileId or tensorKey');
      const m = readSafetensorsMatrix(buf, profile.tensorKey);
      if (m.cols !== profile.dimension) throw new Error(`tensor has ${m.cols} columns, the profile says ${profile.dimension}`);
      const seen = new Set<number>();
      for (const c of concepts) {
        for (const ref of Array.isArray(c?.embeddings) ? c.embeddings : []) {
          if (ref?.profileId !== profileId) continue;
          const r = ref.rowIndex;
          if (!Number.isInteger(r) || r < 0 || r >= m.rows) throw new Error(`row ${r} of ${c.id} is outside the ${m.rows} rows`);
          if (seen.has(r)) throw new Error(`row ${r} is used twice`);
          seen.add(r);
        }
      }
      return { profileId, dimension: m.cols, rowCount: m.rows, data: m.data };
    } catch (err: any) {
      console.warn(`[App] ${name}: embedding profile ${profileId ?? '?'} does not match ${path.basename(stPath)} (${err?.message || err})`);
    }
  }
  console.warn(`[App] ${name}: no embedding profile matches its vector file; loaded text-only`);
  return null;
}
