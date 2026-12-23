// An alias of electron.vite.config.ts: the tokenizer part of transformers.js without its ONNX code
declare module 'vect-tokenizer' {
  export const env: { allowRemoteModels: boolean; localModelPath: string };
  export const AutoTokenizer: { from_pretrained(id: string): Promise<{ encode(text: string): number[] }> };
}
