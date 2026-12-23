import { describe, expect, it } from 'vitest';
import { applyQueryMatrix, createEmbedder, float16ToFloat32, type Tokenizer } from '../embedder';

// One token for each word, between a start and an end token; the model gives token t the vector [t is A, t is B]
const words = ['<s>', '</s>', 'q:', 'a', 'b', 'x'];
const tokenizer: Tokenizer = { encode: (t) => [0, ...t.split(/\s+/).filter(Boolean).map((w) => words.indexOf(w)), 1] };
let asked: number[] = [];
const run = async (ids: number[]) => {
  asked = ids;
  return Float32Array.from(ids.flatMap((i) => [i === 3 ? 1 : 0, i === 4 ? 1 : 0]));
};
const embedder = (maxTokens = 512, queryMatrix: Float32Array | null = null) =>
  createEmbedder({ tokenizer, run, model: { prefixes: { query: 'q: ', passage: '' }, maxTokens, dimensions: 2 }, queryMatrix });

describe('embed', () => {
  it('takes the mean of the tokens of the range, without prefix and special tokens', async () => {
    expect(Array.from(await embedder().embed('x a x', 2, 3, 'word'))).toEqual([1, 0]);
    expect(Array.from(await embedder().embed('x b x', 2, 3, 'passage'))).toEqual([0, 1]);
  });

  it('falls back to all tokens of the text for an empty range', async () => {
    const v = await embedder().embed('a b', 0, 0, 'word');
    expect(v[0]).toBeCloseTo(Math.SQRT1_2);
    expect(v[1]).toBeCloseTo(Math.SQRT1_2);
  });

  it('cuts a long text around the range and keeps the prefix', async () => {
    const text = `${'x '.repeat(20)}a ${'x '.repeat(20)}`;
    expect(Array.from(await embedder(8).embed(text, 40, 41, 'word'))).toEqual([1, 0]);
    expect(asked).toHaveLength(8);
    expect(asked.slice(0, 2)).toEqual([0, 2]);
    expect(asked[7]).toBe(1);
    expect(Array.from(await embedder(8).embed(`${'x '.repeat(20)}b`, 40, 41, 'passage'))).toEqual([0, 1]);
  });

  it('applies the query matrix to queries only', async () => {
    // Swaps the two values
    const matrix = new Float32Array([0, 2, 2, 0]);
    expect(Array.from(await embedder(512, matrix).embed('a', 0, 1, 'word'))).toEqual([0, 1]);
    expect(Array.from(await embedder(512, matrix).embed('a', 0, 1, 'passage'))).toEqual([1, 0]);
    // A longer selection: the sum of the moved and the raw query
    expect(Array.from(await embedder(512, matrix).embed('a', 0, 1, 'text')).map((x) => +x.toFixed(3))).toEqual([0.707, 0.707]);
  });
});

describe('the query matrix', () => {
  it('is row-major: out[j] is the sum over i of q[i] * M[i * dim + j]', () => {
    const out = applyQueryMatrix(new Float32Array([1, 0]), new Float32Array([3, 4, 9, 9]));
    expect(Array.from(out).map((x) => +x.toFixed(2))).toEqual([0.6, 0.8]);
  });

  it('is read from half floats', () => {
    expect(Array.from(float16ToFloat32(new Uint8Array([0, 0x3c, 0, 0xc0, 0x01, 0])))).toEqual([1, -2, 2 ** -24]);
  });
});
