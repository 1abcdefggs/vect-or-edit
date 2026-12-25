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
function project(files: string[], notices = true): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-files-'));
  temps.push(dir);
  const pkg = path.join(dir, 'node_modules/@1abcdefggs/vect-or-engine');
  fs.mkdirSync(pkg, { recursive: true });
  for (const file of files) fs.writeFileSync(path.join(pkg, file), '');
  // WHY by default: the engine cases must fail only for a missing module
  if (notices) {
    fs.mkdirSync(path.join(dir, 'build-dist'));
    fs.writeFileSync(path.join(dir, 'build-dist/THIRD_PARTY_NOTICES.txt'), '');
  }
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

  it('stops when the third-party notices are missing', async () => {
    await expect(pack(project(NAMES, false))).rejects.toThrow('THIRD_PARTY_NOTICES.txt');
  });

  it('stops when a bundled dictionary is missing', async () => {
    const dir = project(NAMES);
    fs.mkdirSync(path.join(dir, 'resources'));
    fs.writeFileSync(path.join(dir, 'resources/bundled-dictionaries.json'), '[{"folder":"wordnet"}]');
    await expect(pack(dir)).rejects.toThrow('build-dist/dictionaries/wordnet/manifest.json');
    fs.mkdirSync(path.join(dir, 'build-dist/dictionaries/wordnet'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'build-dist/dictionaries/wordnet/manifest.json'), '{}');
    await expect(pack(dir)).resolves.toBeUndefined();
  });

  it('is run by electron-builder', () => {
    const { build } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(build.beforePack).toBe('scripts/check-engine-files.cjs');
  });
});
