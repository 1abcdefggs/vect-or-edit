import { describe, it, expect } from 'vitest';
import { parseModelFileKey, isModelId } from '../modelFileKey';

const HUB = 'https://huggingface.co/';

describe('parseModelFileKey', () => {
  it('maps a Transformers.js remote key to the Hugging Face layout', () => {
    expect(parseModelFileKey(`${HUB}Xenova/multilingual-e5-small/resolve/main/onnx/model_quantized.onnx`)).toEqual({
      modelId: 'Xenova/multilingual-e5-small',
      segments: ['Xenova', 'multilingual-e5-small', 'onnx', 'model_quantized.onnx']
    });
    expect(parseModelFileKey(`${HUB}onnx-community/ruri-v3-30m-ONNX/resolve/main/config.json`)?.segments)
      .toEqual(['onnx-community', 'ruri-v3-30m-ONNX', 'config.json']);
  });

  it('refuses local-path keys, other hosts and other revisions', () => {
    for (const key of [
      '/models/Xenova/multilingual-e5-small/config.json',
      'https://example.com/Xenova/m/resolve/main/config.json',
      'http://huggingface.co/Xenova/m/resolve/main/config.json',
      `${HUB}Xenova/m/resolve/v1.0/config.json`,
      `${HUB}Xenova/m/blob/main/config.json`,
      undefined, 42
    ]) {
      expect(parseModelFileKey(key)).toBeNull();
    }
  });

  it('refuses traversal, encoded and odd segments', () => {
    for (const file of [
      '../config.json', 'onnx/../../x', '..', '.', 'a/./b', '%2e%2e/x', 'a\\b', 'c:x', 'x?y', 'x#y',
      '.hidden', 'trailing.', 'CON', 'nul.txt', 'a/b/c/d', '', 'a//b'
    ]) {
      expect(parseModelFileKey(`${HUB}Xenova/m/resolve/main/${file}`)).toBeNull();
    }
    expect(parseModelFileKey(`${HUB}../m/resolve/main/config.json`)).toBeNull();
    expect(parseModelFileKey(`${HUB}Xenova/a--b/resolve/main/config.json`)).toBeNull();
  });
});

describe('isModelId', () => {
  it('accepts owner/model and nothing else', () => {
    expect(isModelId('Xenova/bge-m3')).toBe(true);
    for (const id of ['Xenova', 'a/b/c', '../x', 'a/..', 'a/b--c', '/a', 'a/', 'com1/x', null]) {
      expect(isModelId(id)).toBe(false);
    }
  });
});
