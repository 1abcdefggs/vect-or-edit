/**
 * @api-source electron: app
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-12-10 (app, process and MemoryInfo pages; breaking changes read from 45.0 to part of 23.0; skill electron-api)
 */
/**
 * One log line with the memory the app uses and what the system has left, so a load that failed for lack of memory can
 * be told apart afterwards. Taken when the page has loaded and again a little later, when the embedding model is in.
 */
import { app } from 'electron';

const LATER_MS = 30_000;

/** The fields read from app.getAppMetrics() (all in kilobytes; privateBytes is Windows only) */
export interface ProcessMemory {
  pid: number;
  memory: { workingSetSize: number; privateBytes?: number };
}

/** The fields read from process.getSystemMemoryInfo() (kilobytes; swap is Windows and Linux only) */
export interface SystemMemory {
  free: number;
  swapFree?: number;
}

export function formatMemoryLine(when: string, processes: ProcessMemory[], windowPid: number, system: SystemMemory): string {
  const used = (p: ProcessMemory) => p.memory.privateBytes ?? p.memory.workingSetSize;
  const mb = (kb: number) => `${Math.round(kb / 1024)} MB`;
  const total = processes.reduce((sum, p) => sum + used(p), 0);
  const page = processes.find((p) => p.pid === windowPid);
  return [
    `[Memory] ${when}: app ${mb(total)} in ${processes.length} processes`,
    ...(page ? [`window ${mb(used(page))}`] : []),
    `system free ${mb(system.free)}`,
    ...(system.swapFree !== undefined ? [`swap free ${mb(system.swapFree)}`] : [])
  ].join(', ');
}

/** Below this much free commit (kilobytes) a model load is likely to have failed for lack of memory; it failed at 1 GB */
const LOW_MEMORY_KB = 1.5 * 1024 * 1024;

export function isLowMemory(system: SystemMemory): boolean {
  return (system.swapFree ?? system.free) < LOW_MEMORY_KB;
}

/** Logs now and once more after the model had time to load. `windowPid` returns null when the window is gone */
export function logMemoryUse(windowPid: () => number | null): void {
  const write = (when: string) => {
    const pid = windowPid();
    if (pid === null) return;
    try {
      console.log(formatMemoryLine(when, app.getAppMetrics(), pid, process.getSystemMemoryInfo()));
    } catch (err) {
      console.warn('[Memory] Could not read the memory use:', err);
    }
  };
  write('page loaded');
  setTimeout(() => write(`${LATER_MS / 1000} s later`), LATER_MS).unref?.();
}
