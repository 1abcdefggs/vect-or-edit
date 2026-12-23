import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fake as host, module as hostModule } from './fakeSearchHost';

// The dictionaries reach the search process in memory, and only what changed is sent again. The plaintext hand-off
// file of older versions is never written and is cleaned up.
let userData = '';
vi.mock('electron', () => ({ app: { getPath: () => userData } }));
vi.mock('../engine/rustEngine', () => ({ getEngine: () => null, getVault: () => null }));
vi.mock('../search/searchHost', async () => (await import('./fakeSearchHost')).module);
vi.mock('../embeddingModelStore', () => ({ getModelFolderState: () => ({ path: 'models' }) }));

const km = await import('../engine/knowledgeManager');
const tempFile = () => path.join(userData, 'combined_knowledge_base.json');

describe('loading the dictionaries into the search process', () => {
  beforeEach(async () => {
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-kb-'));
    km.clearKnowledgeSlots();
    km.setActiveEmbeddingModel('none');
    await km.reloadCombinedKnowledgeIndex();
    host.reset();
    addSlot('s1', [{ id: 'a', name: 'apple', vector: [3, 4] }]);
  });
  afterEach(() => fs.rmSync(userData, { recursive: true, force: true }));

  const addSlot = (id: string, items: unknown[]) => {
    const file = path.join(userData, id + '.json');
    fs.writeFileSync(file, JSON.stringify(items));
    const slot = { id, name: id, filePath: file, itemCount: items.length };
    km.knowledgeSlots.push(slot);
    return slot as any;
  };

  it('sends the items and one array of unit vectors, and writes no file', async () => {
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(1);
    const [sent] = host.sent('load-items');
    expect(sent.items).toEqual([expect.objectContaining({ id: 'a', name: 'apple' })]);
    expect(sent.items[0]).not.toHaveProperty('vector');
    expect(sent.vectors).toMatchObject({ refs: ['a'], dimensions: 2 });
    expect(Array.from(sent.vectors.data as Float32Array).map((x) => +x.toFixed(2))).toEqual([0.6, 0.8]);
    expect(km.isKnowledgeReady()).toBe(true);
    expect(fs.existsSync(tempFile())).toBe(false);
  });

  it('loads only what is new or changed, and removes only what is gone', async () => {
    await km.reloadCombinedKnowledgeIndex();
    host.reset();
    addSlot('s2', [{ id: 'b', name: 'b', vector: [1, 0] }]);
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(2);
    expect(host.sent('load-items').map((p) => p.slotId)).toEqual(['s2']);
    host.reset();
    fs.writeFileSync(km.knowledgeSlots[0].filePath, JSON.stringify([{ id: 'a', vector: [1, 0] }, { id: 'c', vector: [0, 1] }]));
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(3);
    expect(host.sent('load-items').map((p) => p.slotId)).toEqual(['s1']);
    host.reset();
    km.knowledgeSlots.splice(0, 1);
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(1);
    expect(host.calls).toEqual([{ type: 'remove', payload: { slotId: 's1' } }]);
  });

  it('sends only the vectors again for another model', async () => {
    await km.reloadCombinedKnowledgeIndex();
    host.reset();
    km.setActiveEmbeddingModel('Xenova/multilingual-e5-small');
    await km.applyEmbeddingModel();
    expect(host.sent('set-model')[0].model).toMatchObject({ id: 'Xenova/multilingual-e5-small', modelFolder: 'models', dimensions: 384 });
    expect(host.sent('load-items')).toEqual([]);
    expect(host.sent('set-vectors')).toEqual([{ slotId: 's1', vectors: null }]);
    expect(km.knowledgeSlots[0].compat).toMatchObject({ state: 'excluded' });
  });

  it('sends everything again after a restart of the process', async () => {
    await km.reloadCombinedKnowledgeIndex();
    host.reset();
    await km.reloadAfterRestart();
    expect(host.sent('load-items')).toHaveLength(1);
  });

  it('keeps the state of a slot when the process stopped during its load', async () => {
    host.fail = (type) => (type === 'load-items' ? new hostModule.SearchProcessGone() : null);
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(0);
    expect((km.knowledgeSlots[0] as any).compat).toBeUndefined();
    expect(km.isKnowledgeReady()).toBe(false);
  });

  it('marks a slot whose file is gone as unreadable and removes it from the search', async () => {
    await km.reloadCombinedKnowledgeIndex();
    host.reset();
    fs.rmSync(km.knowledgeSlots[0].filePath);
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(0);
    expect((km.knowledgeSlots[0] as any).compat).toEqual({ state: 'unreadable', reason: 'missing' });
    expect(host.sent('remove')).toEqual([{ slotId: 's1' }]);
  });

  it('marks a file that is not valid JSON as unreadable (format)', async () => {
    fs.writeFileSync(km.knowledgeSlots[0].filePath, '{ not json');
    await km.reloadCombinedKnowledgeIndex();
    expect((km.knowledgeSlots[0] as any).compat).toEqual({ state: 'unreadable', reason: 'format' });
  });

  it('leaves out of the vectors only the slot whose own entries differ in vector length', async () => {
    const bad = addSlot('bad', [{ id: 'x', vector: [1, 0] }, { id: 'y', vector: [1, 0, 0] }]);
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(3);
    expect(host.sent('load-items')[1].vectors).toBeNull();
    expect(bad.compat).toMatchObject({ state: 'excluded', reason: 'dim-inconsistent' });
  });

  it('keeps one vector length when the model is not announced: the later slot of another length is left out', async () => {
    const longer = addSlot('longer', [{ id: 'z', vector: [1, 0, 0] }]);
    await km.reloadCombinedKnowledgeIndex();
    expect(longer.compat).toMatchObject({ state: 'excluded', reason: 'dim-mismatch-mixed' });
    expect((km.knowledgeSlots[0] as any).compat).toMatchObject({ state: 'unchecked' });
  });

  it('takes a list of 200,000 entries without overflowing the call stack', async () => {
    km.clearKnowledgeSlots();
    const slot = addSlot('big', Array.from({ length: 200_000 }, (_, i) => ({ id: `${i}`, name: 'n', vector: [1, 0] })));
    expect(await km.reloadCombinedKnowledgeIndex()).toBe(200_000);
    expect(slot.compat).toMatchObject({ state: 'unchecked' });
  }, 60_000);

  it('removes from the search process what it held of a dictionary that can no longer be read', async () => {
    await km.reloadCombinedKnowledgeIndex();
    host.reset();
    // WHY a failure of the send: a file that cannot be read is removed by another path
    fs.writeFileSync(km.knowledgeSlots[0].filePath, JSON.stringify([{ id: 'a', name: 'changed, so the stamp differs' }]));
    host.fail = (type) => (type === 'load-items' ? new Error('refused') : null);
    await km.reloadCombinedKnowledgeIndex();
    expect(host.sent('remove')).toEqual([{ slotId: 's1' }]);
  });

  it('removes a dictionary also when the search process is gone for good, and passes other errors on', async () => {
    await km.reloadCombinedKnowledgeIndex();
    host.fail = (type) => (type === 'remove' ? new hostModule.SearchProcessGone() : null);
    km.clearKnowledgeSlots();
    await expect(km.reloadCombinedKnowledgeIndex()).resolves.toBe(0);
    host.fail = null;
    addSlot('s3', [{ id: 'a' }]);
    await km.reloadCombinedKnowledgeIndex();
    host.fail = (type) => (type === 'remove' ? new Error('other') : null);
    km.clearKnowledgeSlots();
    await expect(km.reloadCombinedKnowledgeIndex()).rejects.toThrow('other');
  });

  it('takes the names, definitions and readings of older files, the first of each in the old order', async () => {
    km.clearKnowledgeSlots();
    addSlot('old', [
      { id: '1', label: 'L', summary: 'S', metadata: { name_kana: 'K' } },
      { id: '2', title: 'T', name: 'N', description: 'D', definition: 'F', name_kana: 'K2' },
      { id: '3', prefLabel: 'P', comment: 'C' },
      { id: '4', term: 'M' },
      { id: '5', text: 'X' }
    ]);
    await km.reloadCombinedKnowledgeIndex();
    const items = host.sent('load-items')[0].items;
    expect(items.map((i: any) => [i.name, i.definition, i.reading])).toEqual([['L', 'S', 'K'], ['T', 'D', 'K2'], ['P', 'C', ''], ['M', '', ''], ['X', '', '']]);
  });

  it('answers a replaced model call with the newer one, also when the older one fails', async () => {
    let first = true;
    host.reply = (type) => {
      if (type !== 'set-model') return undefined;
      const failing = first;
      first = false;
      return failing ? Promise.reject(new hostModule.SearchProcessGone()) : { model: 'ready', packages: {} };
    };
    const older = km.applyEmbeddingModel();
    const newer = km.applyEmbeddingModel();
    expect(await older).toEqual({ model: 'ready' });
    expect(await newer).toEqual({ model: 'ready' });
  });

  it('removeCombinedKbTempFile clears a leftover and tolerates a missing file', async () => {
    fs.writeFileSync(tempFile(), '[]');
    await km.removeCombinedKbTempFile();
    expect(fs.existsSync(tempFile())).toBe(false);
    await expect(km.removeCombinedKbTempFile()).resolves.toBeUndefined();
  });
});
