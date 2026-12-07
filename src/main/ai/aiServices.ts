/**
 * @api-source electron: net, safeStorage
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-11-21 (safe-storage page read; async methods only; skill electron-api)
 */
import { net, safeStorage } from 'electron';
import { GoogleGenAI } from '@google/genai';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isValidGeminiModelId, toGeminiModelInfo, type GeminiModelInfo } from '../../shared/geminiModels';
import { AI_HOSTS, withAiEgress } from '../net/egressPolicy';
import { AI_SEND_TIMEOUT_MS, abortAfterTimeout, timeoutMessage } from './sendTimeout';
import { secretsDir } from '../storageRoots';
import { beginSend, CANCELLED_MESSAGE } from './sendCancel';

export type { GeminiModelInfo };

// Cloud LLM API keys are encrypted with the OS key store (safeStorage) and kept in userData/secrets/, one file per provider.
// They never go to localStorage or .settings.json; requests read them here in the main process.
export type ApiKeyProvider = 'gemini' | 'openai' | 'claude';

/** The reply of a chat send. cancelled is set when the user stopped it (sendCancel.ts). */
export type ChatSendResult = { success: boolean; text?: string; error?: string; cancelled?: boolean };

const API_KEY_FILES: Record<ApiKeyProvider, string> = {
  gemini: 'gemini-api-key.bin',
  openai: 'openai-api-key.bin',
  claude: 'claude-api-key.bin'
};

/** Every provider that has a key file, in a fixed order. */
export const API_KEY_PROVIDERS = Object.keys(API_KEY_FILES) as ApiKeyProvider[];

export function isApiKeyProvider(value: unknown): value is ApiKeyProvider {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(API_KEY_FILES, value);
}


function apiKeyPath(provider: ApiKeyProvider): string {
  return path.join(secretsDir(), API_KEY_FILES[provider]);
}

export async function loadStoredApiKey(provider: ApiKeyProvider): Promise<string | undefined> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return undefined;

  try {
    const encrypted = await fs.readFile(apiKeyPath(provider));
    let result: string;
    let shouldReEncrypt: boolean;
    try {
      ({ result, shouldReEncrypt } = await safeStorage.decryptStringAsync(encrypted));
    } catch {
      // Files written by the earlier sync encryptString may not open with the async method: read them once the old way,
      // then store them again in the async format. Remove this branch when the sync methods are gone (Electron 46).
      result = safeStorage.decryptString(encrypted);
      shouldReEncrypt = true;
    }
    if (shouldReEncrypt) {
      // The OS key was rotated: store the key again under the new one. Best effort; reading never fails because of it.
      try {
        await fs.writeFile(apiKeyPath(provider), await safeStorage.encryptStringAsync(result));
      } catch { /* keep the old file */ }
    }
    return result;
  } catch {
    return undefined;
  }
}

export async function hasStoredApiKey(provider: ApiKeyProvider): Promise<boolean> {
  return Boolean(await loadStoredApiKey(provider));
}

export async function saveApiKey(provider: ApiKeyProvider, apiKey: string): Promise<{ success: boolean; error?: string }> {
  const trimmedKey = (apiKey || '').trim();
  if (!trimmedKey) return { success: false, error: 'API key is required.' };
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    return { success: false, error: 'OS secure storage is unavailable.' };
  }

  try {
    await fs.mkdir(secretsDir(), { recursive: true });
    await fs.writeFile(apiKeyPath(provider), await safeStorage.encryptStringAsync(trimmedKey));
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || `Failed to save the ${provider} API key.` };
  }
}

export async function clearApiKey(provider: ApiKeyProvider): Promise<{ success: boolean; error?: string }> {
  try {
    await fs.rm(apiKeyPath(provider), { force: true });
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || `Failed to remove the ${provider} API key.` };
  }
}

const loadStoredGeminiApiKey = () => loadStoredApiKey('gemini');

// The SDK defaults to Node's own fetch, which bypasses Chromium and so the egress policy; net.fetch goes through it
const electronFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
  net.fetch(input instanceof URL ? input.href : input, init);

function geminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({ apiKey, httpOptions: { fetch: electronFetch, timeout: AI_SEND_TIMEOUT_MS } });
}

// The full list is returned so the cache is complete; the settings UI hides models with canGenerate === false.
// Both the SDK path and the REST path map entries through toGeminiModelInfo (id check, length caps, one keep rule).
export async function listGeminiModels(apiKey?: string): Promise<GeminiModelInfo[]> {
  const token = (typeof apiKey === 'string' ? apiKey.trim() : '') || await loadStoredGeminiApiKey();
  if (!token) throw new Error('Gemini API key is not set.');
  return withAiEgress(AI_HOSTS.gemini, () => listGeminiModelsWith(token));
}

async function listGeminiModelsWith(token: string): Promise<GeminiModelInfo[]> {
  try {
    const ai = geminiClient(token);
    const models: GeminiModelInfo[] = [];
    const modelPager = await ai.models.list();
    for await (const model of modelPager as any) {
      const info = toGeminiModelInfo(model);
      if (info) models.push(info);
    }
    if (models.length > 0) return models;
  } catch (sdkError) {
    console.warn('[Gemini] SDK list models failed, falling back to direct REST fetch:', sdkError);
  }

  // Fallback to direct official Google Generative Language API endpoint
  return new Promise((resolve, reject) => {
    // The key travels in a header, not the URL, so it stays out of URL logs and history
    const request = net.request('https://generativelanguage.googleapis.com/v1beta/models');
    request.setHeader('x-goog-api-key', token);
    const stopTimer = abortAfterTimeout(request, () => reject(new Error(timeoutMessage('Gemini API'))));
    let data = '';

    request.on('response', (response) => {
      response.on('data', (chunk) => { data += chunk.toString(); });
      response.on('end', () => {
        stopTimer();
        try {
          const parsed = JSON.parse(data);
          if (parsed.error) {
            return reject(new Error(parsed.error.message || 'Gemini API Error'));
          }
          const rawModels: unknown[] = Array.isArray(parsed.models) ? parsed.models : [];
          const models = rawModels
            .map(toGeminiModelInfo)
            .filter((m): m is GeminiModelInfo => m !== null);
          resolve(models);
        } catch (e: any) {
          reject(new Error(`Failed to parse models response: ${e.message}`));
        }
      });
    });

    request.on('error', (err) => { stopTimer(); reject(err); });
    request.end();
  });
}

/**
 * Lists the model ids of OpenAI or Claude with the user's key (GET /v1/models). Requests go through net.request,
 * so the egress policy applies. Untested against the live APIs: only the parsing is covered by unit tests.
 */
function requestModelIds(url: string, headers: Record<string, string>, label: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const request = net.request({ method: 'GET', url });
    for (const [name, value] of Object.entries(headers)) request.setHeader(name, value);
    const stopTimer = abortAfterTimeout(request, () => reject(new Error(timeoutMessage(label))));
    let data = '';
    request.on('response', (response) => {
      response.on('data', (chunk) => { data += chunk.toString(); });
      response.on('end', () => {
        stopTimer();
        try {
          const parsed = JSON.parse(data);
          if (parsed.error) return reject(new Error(parsed.error.message || `${label} error`));
          if (response.statusCode < 200 || response.statusCode >= 300) {
            return reject(new Error(`${label} returned HTTP ${response.statusCode}`));
          }
          resolve(parseModelIds(parsed));
        } catch (e: any) {
          reject(new Error(`Failed to parse ${label} models response: ${e.message}`));
        }
      });
    });
    request.on('error', (err) => { stopTimer(); reject(err); });
    request.end();
  });
}

/** Reads the ids from a { data: [{ id }] } body; anything else gives an empty list. Exported for tests. */
export function parseModelIds(body: unknown): string[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const ids = data
    .map((item) => (item as { id?: unknown })?.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200);
  return [...new Set(ids)].sort();
}

export async function listOpenAIModels(apiKey?: string): Promise<string[]> {
  const token = (typeof apiKey === 'string' ? apiKey.trim() : '') || await loadStoredApiKey('openai');
  if (!token) throw new Error('OpenAI API key is not set.');
  return withAiEgress(AI_HOSTS.openai, () => requestModelIds(
    'https://api.openai.com/v1/models',
    { Authorization: `Bearer ${token}` },
    'OpenAI API'
  ));
}

export async function listClaudeModels(apiKey?: string): Promise<string[]> {
  const token = (typeof apiKey === 'string' ? apiKey.trim() : '') || await loadStoredApiKey('claude');
  if (!token) throw new Error('Anthropic API key is not set.');
  return withAiEgress(AI_HOSTS.claude, () => requestModelIds(
    'https://api.anthropic.com/v1/models?limit=1000', // the endpoint pages at 20 by default; 1000 is its maximum
    { 'x-api-key': token, 'anthropic-version': '2023-06-01' },
    'Anthropic API'
  ));
}

export async function fetchClaudeSemanticSuggest(prompt: string, apiKey?: string, model?: string, requestId?: string): Promise<ChatSendResult> {
  const token = apiKey || await loadStoredApiKey('claude') || process.env.ANTHROPIC_API_KEY;
  if (!token) {
    throw new Error('Anthropic API key is not set. Please provide it in settings or ANTHROPIC_API_KEY environment variable.');
  }

  const modelName = model || 'claude-opus-5-5';
  // On a safety decline the API reruns the request on a fallback model it picks by category (Opus and Sonnet 5.5 only)
  const useFallback = modelName === 'claude-opus-5-5' || modelName === 'claude-sonnet-5-5';
  console.log(`[Main] Calling Claude API (${modelName})`);
  const send = beginSend(requestId);
  if (send.signal?.aborted) {
    send.end();
    return { success: false, cancelled: true, error: CANCELLED_MESSAGE };
  }

  return withAiEgress(AI_HOSTS.claude, () => new Promise<ChatSendResult>((resolve) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-api-key': token,
      'anthropic-version': '2023-06-01'
    };
    if (useFallback) headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    const request = net.request({
      method: 'POST',
      url: 'https://api.anthropic.com/v1/messages',
      headers
    });
    const stopTimer = abortAfterTimeout(request, () => resolve({ success: false, error: timeoutMessage('Anthropic API') }));
    send.signal?.addEventListener('abort', () => {
      stopTimer();
      request.abort();
      resolve({ success: false, cancelled: true, error: CANCELLED_MESSAGE });
    }, { once: true });

    request.on('response', (response) => {
      let data = '';
      response.on('data', (chunk) => { data += chunk.toString(); });
      response.on('end', () => {
        stopTimer();
        if (response.statusCode === 200) {
          try {
            const parsed = JSON.parse(data);
            if (parsed.stop_reason === 'refusal') {
              resolve({ success: false, error: `Claude declined the request${parsed.stop_details?.category ? ` (${parsed.stop_details.category})` : ''}` });
              return;
            }
            // Current models can return thinking blocks before the answer, so read the text blocks only
            const text = (parsed.content || [])
              .filter((block: { type?: string }) => block.type === 'text')
              .map((block: { text?: string }) => block.text || '')
              .join('');
            resolve({ success: true, text });
          } catch (e) {
            resolve({ success: false, error: 'Failed to parse Anthropic response' });
          }
        } else {
          resolve({ success: false, error: `Anthropic API Error: ${response.statusCode} - ${data}` });
        }
      });
    });

    request.on('error', (err) => {
      stopTimer();
      resolve({ success: false, error: err.message });
    });

    request.write(JSON.stringify({
      model: modelName,
      // Room for thinking as well as the answer; a low cap cuts the answer off
      max_tokens: 16000,
      messages: [{ role: 'user', content: prompt }],
      ...(useFallback ? { fallbacks: 'default' } : {})
    }));
    request.end();
  }).finally(send.end));
}

export async function fetchGeminiSemanticSuggest(prompt: string, apiKey?: string, model?: string, requestId?: string): Promise<ChatSendResult> {
  const token = apiKey || await loadStoredGeminiApiKey() || process.env.GEMINI_API_KEY;
  if (!token) {
    throw new Error('Gemini API key is not set. Please provide it in settings or GEMINI_API_KEY environment variable.');
  }

  // The model id can come from localStorage; refuse anything that is not a plain id instead of sending it on
  // The model is the user's choice: with none selected nothing is sent, and no other model is substituted
  if (!model) {
    return { success: false, error: 'No Gemini model is selected. Choose one in Settings.' };
  }
  if (!isValidGeminiModelId(model)) {
    return { success: false, error: 'Invalid Gemini model id.' };
  }
  const modelName = model;
  console.log(`[Main] Calling Gemini API (${modelName})`);
  const send = beginSend(requestId);
  if (send.signal?.aborted) {
    send.end();
    return { success: false, cancelled: true, error: CANCELLED_MESSAGE };
  }
  try {
    const ai = geminiClient(token);
    // Use proper request format: an array of content objects with role and text parts
    const response = await withAiEgress(AI_HOSTS.gemini, () => ai.models.generateContent({
      model: modelName,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: send.signal ? { abortSignal: send.signal } : undefined
    }));
    // Extract text from response, handling possible missing fields
    const text = (response && (response.text || (response.candidates && response.candidates[0] && response.candidates[0].content && response.candidates[0].content.parts && response.candidates[0].content.parts[0] && response.candidates[0].content.parts[0].text))) || '';
    if (!text) {
      // Return failure if Gemini returned no usable text
      return { success: false, error: 'Gemini returned empty response.' };
    }
    return { success: true, text };
  } catch (error: any) {
    if (send.signal?.aborted) return { success: false, cancelled: true, error: CANCELLED_MESSAGE };
    return { success: false, error: error.message || 'Gemini request failed.' };
  } finally {
    send.end();
  }
}

export async function fetchOpenAISemanticSuggest(prompt: string, apiKey?: string, model?: string, requestId?: string): Promise<ChatSendResult> {
  const token = apiKey || await loadStoredApiKey('openai') || process.env.OPENAI_API_KEY;
  if (!token) {
    throw new Error('OpenAI API key is not set. Please provide it in settings or OPENAI_API_KEY environment variable.');
  }

  const modelName = model || 'gpt-4o-mini';
  console.log(`[Main] Calling OpenAI API (${modelName})`);
  const send = beginSend(requestId);
  if (send.signal?.aborted) {
    send.end();
    return { success: false, cancelled: true, error: CANCELLED_MESSAGE };
  }

  return withAiEgress(AI_HOSTS.openai, () => new Promise<ChatSendResult>((resolve) => {
    const request = net.request({
      method: 'POST',
      url: 'https://api.openai.com/v1/chat/completions',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });
    const stopTimer = abortAfterTimeout(request, () => resolve({ success: false, error: timeoutMessage('OpenAI API') }));
    send.signal?.addEventListener('abort', () => {
      stopTimer();
      request.abort();
      resolve({ success: false, cancelled: true, error: CANCELLED_MESSAGE });
    }, { once: true });

    request.on('response', (response) => {
      let data = '';
      response.on('data', (chunk) => { data += chunk.toString(); });
      response.on('end', () => {
        stopTimer();
        if (response.statusCode === 200) {
          try {
            const parsed = JSON.parse(data);
            const text = parsed.choices?.[0]?.message?.content || '';
            resolve({ success: true, text });
          } catch (e) {
            resolve({ success: false, error: 'Failed to parse OpenAI response' });
          }
        } else {
          resolve({ success: false, error: `OpenAI API Error: ${response.statusCode} - ${data}` });
        }
      });
    });

    request.on('error', (err) => {
      stopTimer();
      resolve({ success: false, error: err.message });
    });

    request.write(JSON.stringify({
      model: modelName,
      messages: [{ role: 'user', content: prompt }]
    }));
    request.end();
  }).finally(send.end));
}

// ---------------------------------------------------------------------------
// LLM-as-Embedding bridge
// ---------------------------------------------------------------------------

/** Resize / pad an array to a target length. */
function resizeVector(raw: number[], size: number): number[] {
  if (raw.length === 0) return new Array(size).fill(0);
  return Array.from({ length: size }, (_, i) => raw[i % raw.length] ?? 0);
}

/** L2-normalise so cosine similarity works correctly. */
function l2Normalize(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
  return vec.map(v => v / norm);
}

/** Parse comma-separated or whitespace-separated floats from an LLM response. */
function parseFloats(text: string): number[] {
  return text
    .replace(/```[^`]*```/gs, '')   // strip markdown fences
    .replace(/[^\d.eE+,-]/g, ' ')   // keep numeric characters
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
    .filter(n => !Number.isNaN(n));
}

/**
 * fetchLLMEmbedding
 *
 * Converts text → pseudo-vector by asking an LLM to emit floats.
 * Intentionally exposed so users can compare LLM-produced vectors
 * against a proper embedding model (educational / experimental feature).
 *
 * @param text       - source text
 * @param provider   - 'gemini' | 'claude' | 'openai'
 * @param model      - model name (optional, falls back to stored default)
 * @param apiKey     - API key (optional, falls back to stored key)
 * @param dimensions - output vector length (default 64)
 */
export async function fetchLLMEmbedding(
  text: string,
  provider: 'gemini' | 'claude' | 'openai' = 'gemini',
  model?: string,
  apiKey?: string,
  dimensions = 64
): Promise<{ success: boolean; vector?: number[]; error?: string }> {
  const prompt =
    `Return exactly ${dimensions} comma-separated floating-point numbers between -1 and 1 ` +
    `that semantically represent this text. Reply with numbers only.\n\nText: "${text}"`;

  try {
    let result: { success: boolean; text?: string; error?: string };

    if (provider === 'claude') {
      result = await fetchClaudeSemanticSuggest(prompt, apiKey, model);
    } else if (provider === 'openai') {
      result = await fetchOpenAISemanticSuggest(prompt, apiKey, model);
    } else {
      result = await fetchGeminiSemanticSuggest(prompt, apiKey, model);
    }

    if (!result.success || !result.text) {
      return { success: false, error: result.error ?? 'LLM returned empty response' };
    }

    const raw = parseFloats(result.text);
    if (raw.length === 0) {
      return { success: false, error: 'LLM response contained no parseable numbers' };
    }

    const vector = l2Normalize(resizeVector(raw, dimensions));
    return { success: true, vector };

  } catch (err: any) {
    return { success: false, error: err.message ?? 'fetchLLMEmbedding failed' };
  }
}
