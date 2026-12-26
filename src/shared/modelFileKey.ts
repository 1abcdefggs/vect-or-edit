/**
 * The one rule that turns a Transformers.js cache key into a path inside the model folder (Hugging Face layout).
 * The worker uses it to skip keys that can never be a model file; the main process applies it again before it
 * touches the disk, so a page cannot name a path of its own.
 *
 * Accepted key: https://huggingface.co/<owner>/<model>/resolve/main/<file>, where <file> is one to three segments
 * (for example onnx/model_quantized.onnx). Result: { modelId: '<owner>/<model>', segments: [owner, model, ...file] }.
 */
export const MODEL_FILE_HOST = 'https://huggingface.co/';

/** owner and model name: the pattern of embeddingUserModels.js, without '--' or '..' (Hugging Face refuses both) */
const ID_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
/** One segment of a file path below the model: letters, digits, '.', '_' and '-', never a dot segment */
const FILE_SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
/** Names Windows reserves for devices, with or without an extension */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;
const MAX_FILE_DEPTH = 3;

/** The model itself, by far the biggest file */
export const MODEL_WEIGHTS_FILE = 'onnx/model_quantized.onnx';

/**
 * The files a model needs before it counts as downloaded: the worker loads dtype 'q8' (search/worker.js), which is
 * onnx/model_quantized.onnx, and the tokenizer. Keep in step with the pipeline options in worker.js.
 */
export const REQUIRED_MODEL_FILES: readonly string[] = [
  'config.json', 'tokenizer.json', 'tokenizer_config.json', MODEL_WEIGHTS_FILE
];

/** The model's page, for people */
export const modelPageUrl = (modelId: string): string => MODEL_FILE_HOST + modelId;

/** The address the worker downloads a model file from. The same form is read back by parseModelFileKey */
export const modelFileUrl = (modelId: string, file: string): string => `${modelPageUrl(modelId)}/resolve/main/${file}`;

export interface ModelFileKey {
  modelId: string;
  segments: string[];
}

function okSegment(segment: string, pattern: RegExp): boolean {
  return pattern.test(segment) && !segment.endsWith('.') && !segment.includes('..') && !RESERVED.test(segment);
}

/** True for a folder or file name that may appear in a model file path (also an owner or model name) */
export function isModelFileSegment(segment: string): boolean {
  return okSegment(segment, FILE_SEGMENT) || okSegment(segment, ID_SEGMENT);
}

/** True for owner/model ids the model folder may hold */
export function isModelId(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  const parts = id.split('/');
  return parts.length === 2 && parts.every((p) => okSegment(p, ID_SEGMENT) && !p.includes('--'));
}

/** The model file a cache key names, or null for any other key (local paths, other hosts, revisions, odd segments) */
export function parseModelFileKey(key: unknown): ModelFileKey | null {
  if (typeof key !== 'string' || !key.startsWith(MODEL_FILE_HOST)) return null;
  const rest = key.slice(MODEL_FILE_HOST.length);
  if (/[?#%\\:]/.test(rest)) return null;
  const parts = rest.split('/');
  // owner, model, 'resolve', 'main', then the file
  if (parts.length < 5 || parts.length > 4 + MAX_FILE_DEPTH) return null;
  const [owner, model, resolve, revision, ...file] = parts;
  const modelId = `${owner}/${model}`;
  if (!isModelId(modelId) || resolve !== 'resolve' || revision !== 'main') return null;
  if (!file.every((s) => okSegment(s, FILE_SEGMENT))) return null;
  return { modelId, segments: [owner, model, ...file] };
}
