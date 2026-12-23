// Text and a character range in, the unit vector of that range out. Tokenizer and ONNX session of the selected model.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { REQUIRED_MODEL_FILES } from '../../shared/modelFileKey';
import type { ModelSpec } from './protocol';

/** word: one word in its sentence; text: a longer selection; passage: something to be found */
export type TextKind = 'word' | 'text' | 'passage';
export interface Embedder {
  embed(text: string, from: number, to: number, kind: TextKind): Promise<Float32Array>;
}

export interface Tokenizer {
  encode(text: string): number[];
}
/** Token ids of one text in, one vector per token (row after row) out */
export type RunModel = (ids: number[]) => Promise<Float32Array>;

// WHY 512: the usual limit, for a model that states none
const DEFAULT_MAX_TOKENS = 512;

export function normalize(v: Float32Array): Float32Array {
  let sum = 0;
  for (const x of v) sum += x * x;
  const norm = Math.sqrt(sum);
  if (norm) for (let i = 0; i < v.length; i++) v[i] /= norm;
  return v;
}

/** M x q scaled to length 1; row-major, out[j] = sum over i of q[i] * M[i * dim + j] */
export function applyQueryMatrix(q: Float32Array, matrix: Float32Array): Float32Array {
  const dim = q.length;
  const out = new Float32Array(dim);
  for (let i = 0; i < dim; i++) {
    const x = q[i];
    for (let j = 0; j < dim; j++) out[j] += x * matrix[i * dim + j];
  }
  return normalize(out);
}

/** WHY by hand: Float16Array is not in every Node version the app runs on */
export function float16ToFloat32(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) {
    const h = view.getUint16(i * 2, true);
    const exponent = (h >> 10) & 31;
    const fraction = h & 1023;
    const value = exponent === 0 ? fraction * 2 ** -24 : exponent === 31 ? (fraction ? NaN : Infinity) : (1024 + fraction) * 2 ** (exponent - 25);
    out[i] = h & 0x8000 ? -value : value;
  }
  return out;
}

export function createEmbedder(options: {
  tokenizer: Tokenizer;
  run: RunModel;
  model: Pick<ModelSpec, 'prefixes' | 'maxTokens' | 'dimensions'>;
  queryMatrix?: Float32Array | null;
}): Embedder {
  const { tokenizer, run, model, queryMatrix } = options;
  const max = model.maxTokens ?? DEFAULT_MAX_TOKENS;
  return {
    async embed(text, from, to, kind) {
      const prefix = model.prefixes[kind === 'passage' ? 'passage' : 'query'];
      let ids = tokenizer.encode(prefix + text);
      // Where the text begins (after the first special token and the prefix) and where the range stands
      const head = tokenizer.encode(prefix.trimEnd()).length - 1;
      let start = tokenizer.encode((prefix + text.slice(0, from)).trimEnd()).length - 1;
      let end = Math.min(tokenizer.encode(prefix + text.slice(0, to)).length - 1, ids.length - 1);
      if (end <= start) {
        start = head;
        end = ids.length - 1;
      }
      if (ids.length > max) {
        // WHY around the range: a cut at the end could lose the selection itself
        const room = Math.max(1, max - head - 1);
        const spare = Math.max(0, room - (end - start));
        const cut = Math.max(head, Math.min(start - Math.floor(spare / 2), ids.length - 1 - room));
        ids = [...ids.slice(0, head), ...ids.slice(cut, cut + room), ids[ids.length - 1]];
        start = head + (start - cut);
        end = Math.min(head + (end - cut), ids.length - 1);
      }
      const states = await run(ids);
      const dim = model.dimensions;
      if (states.length !== ids.length * dim) throw new Error(`the model gives ${states.length / ids.length} values for a token, the registry says ${dim}`);
      const out = new Float32Array(dim);
      for (let t = start; t < end; t++) for (let j = 0; j < dim; j++) out[j] += states[t * dim + j];
      normalize(out);
      // WHY queries only: the matrix was fitted to move a query towards the stored passages
      if (kind === 'passage' || !queryMatrix) return out;
      const moved = applyQueryMatrix(out, queryMatrix);
      if (kind === 'word') return moved;
      // WHY both for a longer text: the matrix was fitted on single words; the sum finds descriptions best (measured)
      return normalize(moved.map((x, i) => x + out[i]));
    }
  };
}

export function isModelDownloaded(model: ModelSpec): boolean {
  return REQUIRED_MODEL_FILES.every((f) => fs.existsSync(path.join(model.modelFolder, model.id, f)));
}

/** The tokenizer of transformers.js (bundled, see electron.vite.config.ts) and onnxruntime-node from that package's folder */
export async function loadEmbedder(model: ModelSpec, queryMatrix: Float32Array | null): Promise<Embedder> {
  const { AutoTokenizer, env } = await import('vect-tokenizer');
  env.allowRemoteModels = false;
  env.localModelPath = model.modelFolder;
  const tokenizer = await AutoTokenizer.from_pretrained(model.id);

  // WHY from there: onnxruntime-node is that package's own dependency and already in the installer
  const require = createRequire(import.meta.url);
  const ort = createRequire(require.resolve('@huggingface/transformers'))('onnxruntime-node');
  const session = await ort.InferenceSession.create(path.join(model.modelFolder, model.id, 'onnx', 'model_quantized.onnx'), {
    // WHY at most 4: more threads do not make one short text faster, and the window needs the rest
    intraOpNumThreads: Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)))
  });
  const outputName: string = session.outputNames.find((n: string) => /last_hidden|token_emb/.test(n)) ?? session.outputNames[0];

  const run: RunModel = async (ids) => {
    const tensor = (data: BigInt64Array) => new ort.Tensor('int64', data, [1, ids.length]);
    const feeds: Record<string, unknown> = {};
    for (const name of session.inputNames) {
      if (name === 'input_ids') feeds[name] = tensor(BigInt64Array.from(ids, (x) => BigInt(x)));
      else if (name === 'attention_mask') feeds[name] = tensor(new BigInt64Array(ids.length).fill(1n));
      else feeds[name] = tensor(new BigInt64Array(ids.length));
    }
    return (await session.run(feeds))[outputName].data as Float32Array;
  };
  return createEmbedder({ tokenizer: { encode: (t) => tokenizer.encode(t) }, run, model, queryMatrix });
}
