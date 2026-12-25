// Puts the dictionaries of resources/bundled-dictionaries.json into build-dist/dictionaries, from where electron-builder packs them.
// WHY downloaded: the files are larger than Git takes. WHY a checksum: only the reviewed archive may reach an installer.
// usage: node scripts/fetch-dictionaries.mjs [folder that already holds the archives]
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'build-dist/dictionaries');
const localDir = process.argv[2];
const list = JSON.parse(fs.readFileSync(path.join(root, 'resources/bundled-dictionaries.json'), 'utf8'));

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const { folder, url, sha256 } of list) {
  const name = path.posix.basename(new URL(url).pathname);
  let data;
  if (localDir) data = fs.readFileSync(path.join(localDir, name));
  else {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    data = Buffer.from(await res.arrayBuffer());
  }
  const actual = crypto.createHash('sha256').update(data).digest('hex');
  if (actual !== sha256) throw new Error(`${name}: sha256 is ${actual}, expected ${sha256}`);
  fs.writeFileSync(path.join(out, name), data);
  // WHY a relative name with cwd: GNU tar takes the "C:" of a whole Windows path for a host name
  const tar = spawnSync('tar', ['-xzf', name], { cwd: out, stdio: 'inherit' });
  fs.rmSync(path.join(out, name));
  if (tar.status !== 0) throw new Error(`${name} was not unpacked`);
  if (!fs.existsSync(path.join(out, folder, 'manifest.json'))) throw new Error(`${name} holds no ${folder}/manifest.json`);
  console.log(`Unpacked ${folder}`);
}
