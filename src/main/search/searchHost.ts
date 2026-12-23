/**
 * @api-source electron: app, utilityProcess
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-23 (utilityProcess.fork with stdio and serviceName, child postMessage and exit; skill electron-api)
 */
// The only file of this folder that the main process imports: it starts the search process, sends it requests and
// starts it again after a crash.
import fs from 'node:fs';
import path from 'node:path';
import { app, utilityProcess } from 'electron';
import type { InitMessage, ReplyMessage, Requests, RequestType } from './protocol';

export type { ModelSpec, ModelState, PackageLoad, PackageVectors, PlainItem, PlainVectors } from './protocol';

// WHY 10 s: far above a search (under 0.1 s); it only catches a process that hangs
const SEARCH_TIMEOUT_MS = 10_000;
// WHY 3 in 10 minutes: one crash is bad luck, a fourth is a file that crashes it every time
const MAX_RESTARTS = 3;
const RESTART_WINDOW_MS = 10 * 60_000;
// Requests that build an index or load a model: they have no time limit, and the process answers nothing meanwhile
const LOADING: ReadonlySet<RequestType> = new Set(['check-package', 'load-package', 'load-items', 'set-vectors', 'set-model']);
const TIMED: ReadonlySet<RequestType> = new Set(['search', 'embed']);

/** The request was lost with the process; it is sent again after the restart */
export class SearchProcessGone extends Error {
  constructor() {
    super('the search process stopped');
  }
}

export interface Child {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (message: any) => void): unknown;
  on(event: 'exit', listener: (code: number) => void): unknown;
  kill(): unknown;
  stdout?: NodeJS.ReadableStream | null;
  stderr?: NodeJS.ReadableStream | null;
}

interface Pending {
  type: RequestType;
  resolve: (value: any) => void;
  reject: (err: unknown) => void;
  timer?: ReturnType<typeof setTimeout>;
}

export function createSearchHost(deps: { fork: () => Child; init: () => InitMessage }) {
  let child: Child | null = null;
  let nextId = 0;
  let failed = false;
  let stopped = false;
  let restarts: number[] = [];
  const pending = new Map<number, Pending>();
  const restartListeners: (() => void)[] = [];
  const failListeners: (() => void)[] = [];

  const loading = () => [...pending.values()].some((p) => LOADING.has(p.type));
  /** WHY restarted after every change: the 10 s begin when no loading is under way */
  function setTimers(): void {
    const busy = loading();
    for (const [id, p] of pending) {
      if (!TIMED.has(p.type)) continue;
      if (busy) {
        clearTimeout(p.timer);
        p.timer = undefined;
      } else {
        p.timer ??= setTimeout(() => {
          pending.delete(id);
          p.reject(new Error('the search took too long'));
        }, SEARCH_TIMEOUT_MS);
      }
    }
  }

  function start(): Child {
    const next = deps.fork();
    child = next;
    for (const stream of [next.stdout, next.stderr]) {
      stream?.on('data', (chunk) => console[stream === next.stderr ? 'warn' : 'log'](String(chunk).trimEnd()));
    }
    next.on('message', (reply: ReplyMessage) => {
      const p = pending.get(reply.id);
      if (!p) return;
      pending.delete(reply.id);
      clearTimeout(p.timer);
      if (reply.ok) p.resolve(reply.result);
      else p.reject(Object.assign(new Error(reply.error.message), { errorCode: reply.error.errorCode, errorParams: reply.error.errorParams }));
      setTimers();
    });
    next.on('exit', (code) => {
      if (child !== next || stopped) return;
      child = null;
      console.error(`[App] The search process stopped (code ${code})`);
      for (const p of pending.values()) {
        clearTimeout(p.timer);
        p.reject(new SearchProcessGone());
      }
      pending.clear();
      const now = Date.now();
      restarts = restarts.filter((t) => now - t < RESTART_WINDOW_MS);
      if (restarts.length >= MAX_RESTARTS) {
        failed = true;
        failListeners.forEach((f) => f());
        return;
      }
      restarts.push(now);
      start();
      restartListeners.forEach((f) => f());
    });
    next.postMessage({ id: ++nextId, type: 'init', payload: deps.init() });
    return next;
  }

  return {
    request<T extends RequestType>(type: T, payload: Requests[T][0]): Promise<Requests[T][1]> {
      if (failed || stopped) return Promise.reject(new SearchProcessGone());
      return new Promise((resolve, reject) => {
        const target = child ?? start();
        const id = ++nextId;
        pending.set(id, { type, resolve, reject });
        target.postMessage({ id, type, payload });
        setTimers();
      });
    },
    onRestart(listener: () => void): void {
      restartListeners.push(listener);
    },
    onFailed(listener: () => void): void {
      failListeners.push(listener);
    },
    hasFailed: () => failed,
    stop(): void {
      stopped = true;
      child?.kill();
      child = null;
    }
  };
}

const NATIVE = 'vect-engine-v4.win32-x64-msvc.node';

/** The native module of engine-v4: in the resources when packaged; in development VECT_ENGINE_V4, then the package */
export function nativeEnginePath(): string | null {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, 'vect-or-engine', NATIVE)]
    : [process.env.VECT_ENGINE_V4, path.join(app.getAppPath(), 'node_modules/@1abcdefggs/vect-or-engine', NATIVE)];
  return candidates.find((c): c is string => !!c && fs.existsSync(c)) ?? null;
}

export const searchHost = createSearchHost({
  fork: () => utilityProcess.fork(path.join(__dirname, 'searchProcess.js'), [], { stdio: 'pipe', serviceName: 'vect-search' }) as unknown as Child,
  init: () => ({
    nativePath: nativeEnginePath(),
    resourcesDir: app.isPackaged ? path.join(process.resourcesPath, 'search') : path.join(app.getAppPath(), 'resources/search')
  })
});
