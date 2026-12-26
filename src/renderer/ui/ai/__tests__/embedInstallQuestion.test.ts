import { describe, expect, it, vi } from 'vitest';
import { parseModelFileKey } from '../../../../shared/modelFileKey';

vi.mock('../../../core/i18n.js', () => ({ t: (key: string) => key }));
vi.mock('../../../core/externalActions.js', () => ({ openExternalUrl: vi.fn() }));
vi.mock('../../../search/embeddingModels.js', () => ({}));
vi.mock('../../notifications/confirmModal.js', () => ({}));

const { installFacts } = await import('../embedInstallQuestion.js');
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

describe('installFacts', () => {
  it('shows the address the model file is really fetched from', () => {
    const { download } = installFacts(MODEL, { sizeMB: 118, isDownloaded: false });
    expect(download?.url).toBe(`https://huggingface.co/${MODEL}/resolve/main/onnx/model_quantized.onnx`);
    // The rule that names the worker's downloads accepts it as this model's file
    expect(parseModelFileKey(download?.url)).toEqual({ modelId: MODEL, segments: [...MODEL.split('/'), 'onnx', 'model_quantized.onnx'] });
    expect(download).toMatchObject({ page: `https://huggingface.co/${MODEL}`, sizeMB: 118, otherFiles: 3 });
  });

  it('names no size for a model added by the user without one', () => {
    expect(installFacts('me/own', { sizeMB: undefined, isDownloaded: false }).download?.sizeMB).toBeNull();
  });

  it('shows no download for a model that is already here', () => {
    expect(installFacts(MODEL, { sizeMB: 118, isDownloaded: true })).toEqual({ model: MODEL, download: null });
  });
});
