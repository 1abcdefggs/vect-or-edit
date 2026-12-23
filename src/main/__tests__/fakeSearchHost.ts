// The search host of the tests: it records what the main process sends and answers like the search process.
import type { PackageVectors } from '../search/protocol';

class SearchProcessGone extends Error {}

export const fake = {
  calls: [] as { type: string; payload: any }[],
  vectors: { state: 'loaded', model: 'Xenova/multilingual-e5-small', dimension: 384, spaceId: 'F.embedding.e5small' } as PackageVectors,
  fail: null as ((type: string) => unknown) | null,
  /** A reply of the test's own; undefined means the usual one */
  reply: null as ((type: string) => unknown) | null,
  reset(): void {
    this.calls = [];
    this.fail = null;
    this.reply = null;
    this.vectors = { state: 'loaded', model: 'Xenova/multilingual-e5-small', dimension: 384, spaceId: 'F.embedding.e5small' };
  },
  sent(type: string): any[] {
    return this.calls.filter((c) => c.type === type).map((c) => c.payload);
  }
};

export const module = {
  SearchProcessGone,
  searchHost: {
    async request(type: string, payload: any): Promise<any> {
      fake.calls.push({ type, payload });
      const error = fake.fail?.(type);
      if (error) throw error;
      const own = fake.reply?.(type);
      if (own !== undefined) return own;
      if (type === 'load-package') return { count: 2, lexiconId: 'ex', sourceNames: {}, knowledgeVersion: '0.1', vectors: fake.vectors };
      if (type === 'set-model') return { model: 'ready', packages: {} };
      return null;
    },
    hasFailed: () => false
  }
};
