import { describe, it, expect, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: class {} }));

const { captureLog, captureRendererConsole, exportLogBacklog, mainLogBuffer } = await import('../logger');

describe('log backlog', () => {
  it('gives every entry a unique, increasing id', () => {
    captureLog('INFO', ['first']);
    captureLog('WARN', ['second']);
    const [a, b] = mainLogBuffer.slice(-2);
    expect(b.id).toBeGreaterThan(a.id);
  });

  it('returns a snapshot of everything logged so far', () => {
    captureLog('ERROR', ['boom'], 'Test:Source');
    const backlog = exportLogBacklog();
    const last = backlog[backlog.length - 1];
    expect(last).toMatchObject({ level: 'ERROR', source: 'Test:Source', message: 'boom' });
    // A snapshot: later entries do not mutate what was already handed over
    captureLog('INFO', ['later']);
    expect(backlog[backlog.length - 1]).toBe(last);
  });
});

describe('renderer console capture', () => {
  it('maps info, warning and error to INFO, WARN and ERROR', () => {
    const before = mainLogBuffer.length;
    captureRendererConsole('info', 'a', 'app.js', 1);
    captureRendererConsole('warning', 'b', 'app.js', 2);
    captureRendererConsole('error', 'c', 'app.js', 3);
    const levels = mainLogBuffer.slice(before).map((e) => [e.level, e.source]);
    expect(levels).toEqual([['INFO', 'Renderer'], ['WARN', 'Renderer'], ['ERROR', 'Renderer']]);
  });

  it('skips debug output', () => {
    const before = mainLogBuffer.length;
    captureRendererConsole('debug', 'chatty', 'app.js', 1);
    expect(mainLogBuffer.length).toBe(before);
  });

  it('skips ResizeObserver loop noise at any level', () => {
    const before = mainLogBuffer.length;
    captureRendererConsole('error', 'ResizeObserver loop completed with undelivered notifications.', 'app.js', 1);
    captureRendererConsole('warning', 'ResizeObserver loop limit exceeded', 'app.js', 2);
    expect(mainLogBuffer.length).toBe(before);
  });

  it('keeps other messages that mention ResizeObserver', () => {
    const before = mainLogBuffer.length;
    captureRendererConsole('error', 'Failed: ResizeObserver loop', 'app.js', 1);
    expect(mainLogBuffer.length).toBe(before + 1);
  });
});
