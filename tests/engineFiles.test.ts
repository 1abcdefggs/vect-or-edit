import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(__dirname, '..');
const NAMES = ['vect-engine-v4.win32-x64-msvc.node', 'vect-or-engine.win32-x64-msvc.node'];
const temps: string[] = [];

/** A project folder whose engine package holds only the given files */
function project(files: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-files-'));
  temps.push(dir);
  const pkg = path.join(dir, 'node_modules/@1abcdefggs/vect-or-engine');
  fs.mkdirSync(pkg, { recursive: true });
  for (const file of files) fs.writeFileSync(path.join(pkg, file), '');
  return dir;
}

const pack = (projectDir: string) =>
  require('../scripts/check-engine-files.cjs').default({ packager: { projectDir } });

afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('engine files check before packaging', () => {
  it('passes when both native modules are there', async () => {
    await expect(pack(project(NAMES))).resolves.toBeUndefined();
  });

  it.each(NAMES)('stops when %s is missing', async (missing) => {
    await expect(pack(project(NAMES.filter((n) => n !== missing)))).rejects.toThrow(missing);
  });

  it('is run by electron-builder', () => {
    const { build } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(build.beforePack).toBe('scripts/check-engine-files.cjs');
  });
});
