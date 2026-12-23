import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '' }, utilityProcess: {} }));
const { createSearchHost, SearchProcessGone } = await import('../searchHost');

class FakeChild {
  sent: any[] = [];
  listeners: Record<string, (x: any) => void> = {};
  postMessage(m: any) { this.sent.push(m); }
  on(event: string, l: (x: any) => void) { this.listeners[event] = l; }
  kill() {}
  answer(type: string, result: unknown = null) {
    const m = this.sent.find((s) => s.type === type);
    this.listeners.message({ id: m.id, ok: true, result });
  }
}

let children: FakeChild[];
const host = () => createSearchHost({
  fork: () => { const c = new FakeChild(); children.push(c); return c; },
  init: () => ({ nativePath: null, resourcesDir: 'r' })
});
const search = { request: {} as any };

beforeEach(() => {
  children = [];
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

describe('the search host', () => {
  it('starts the process once, at the first request, with the paths first', async () => {
    const h = host();
    expect(children).toHaveLength(0);
    const done = h.request('search', search);
    void h.request('remove', { slotId: 'a' });
    expect(children).toHaveLength(1);
    expect(children[0].sent.map((m) => m.type)).toEqual(['init', 'search', 'remove']);
    children[0].answer('search', 'answer');
    expect(await done).toBe('answer');
  });

  it('gives a search 10 seconds, counted from the end of the loading', async () => {
    const h = host();
    void h.request('load-package', {} as any).catch(() => {});
    let error = '';
    void h.request('search', search).catch((e) => { error = e.message; });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(error).toBe('');
    children[0].answer('load-package');
    await vi.advanceTimersByTimeAsync(9_999);
    expect(error).toBe('');
    await vi.advanceTimersByTimeAsync(1);
    expect(error).toBe('the search took too long');
  });

  it('starts again after a crash, three times, then reports the failure', async () => {
    const h = host();
    const restarted = vi.fn();
    const failed = vi.fn();
    h.onRestart(restarted);
    h.onFailed(failed);
    const lost = h.request('search', search).catch((e) => e);
    children[0].listeners.exit(1);
    expect(await lost).toBeInstanceOf(SearchProcessGone);
    children[1].listeners.exit(1);
    children[2].listeners.exit(1);
    expect(restarted).toHaveBeenCalledTimes(3);
    expect(failed).not.toHaveBeenCalled();
    children[3].listeners.exit(1);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(h.hasFailed()).toBe(true);
    expect(children).toHaveLength(4);
    await expect(h.request('search', search)).rejects.toBeInstanceOf(SearchProcessGone);
  });

  it('does not start again when it was stopped', () => {
    const h = host();
    void h.request('remove', { slotId: 'a' });
    h.stop();
    children[0].listeners.exit(0);
    expect(children).toHaveLength(1);
  });
});
