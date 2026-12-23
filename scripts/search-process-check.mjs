// Builds, starts the built search process in Electron with a temporary user data folder, adds one v4 package,
// runs ten searches and prints times, memory and results. Not part of CI: it needs a package and a model.
//   VECT_ENGINE_V4=<engine-v4 .node> node scripts/search-process-check.mjs <package folder> <model folder> [model id]
//   --no-build uses the files already in out/
import { execSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2).filter((a) => a !== '--no-build');
const [packageDir, modelFolder, modelId = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'] = args;
if (!packageDir || !modelFolder) {
  console.error('usage: node scripts/search-process-check.mjs <package folder> <model folder> [model id]');
  process.exit(1);
}
// WHY first and loud: an older engine module still searches, only worse, and must not reach a release unnoticed
const { Engine } = createRequire(import.meta.url)(path.resolve(process.env.VECT_ENGINE_V4 ?? 'VECT_ENGINE_V4-is-not-set'));
for (const name of ['mixRows', 'rowVectors']) if (typeof Engine.prototype[name] !== 'function') throw new Error(`the engine module lacks ${name}`);
if (!process.argv.includes('--no-build')) execSync('npx electron-vite build', { cwd: root, stdio: 'inherit' });

const entry = JSON.parse(fs.readFileSync(path.join(root, 'src/shared/embeddingRegistry.json'), 'utf-8')).models.find((m) => m.id === modelId);
const config = {
  script: path.join(root, 'out/main/searchProcess.js'),
  init: { nativePath: process.env.VECT_ENGINE_V4 ?? null, resourcesDir: path.join(root, 'resources/search') },
  dir: path.resolve(packageDir),
  model: {
    id: entry.id, modelFolder: path.resolve(modelFolder), revision: entry.revision, spaceId: entry.spaceId ?? entry.id,
    dimensions: entry.dimensions, maxTokens: entry.maxTokens, prefixes: entry.prefixes ?? { query: '', passage: '' }
  }
};
const SEARCHES = [
  ['bank', 'She sat on the ', ' of the river and watched the water.'],
  ['bank', 'He went to the ', ' to open a savings account.'],
  ['light', 'This suitcase is very ', ', I can carry it easily.'],
  ['run', 'They ', ' a small restaurant in the old town.'],
  ['spring', 'The ', ' in the mattress is broken.'],
  ['heart attack', 'The patient was admitted after a ', ' last night.'],
  ['charge', 'The battery needs a full ', ' before the trip.'],
  ['diabet', '', ''],
  ['the doctor prescribed a new medicine for high blood pressure', '', ''],
  ['photosynthesis', 'Plants make their food by ', ' in the leaves.']
];

const main = `
const { app, utilityProcess } = require('electron');
const config = ${JSON.stringify(config)};
const searches = ${JSON.stringify(SEARCHES)};
app.setPath('userData', process.env.CHECK_USER_DATA);
app.whenReady().then(async () => {
  const started = performance.now();
  const since = () => Math.round(performance.now() - started) + ' ms';
  const child = utilityProcess.fork(config.script, [], { stdio: 'pipe', serviceName: 'vect-search' });
  child.stdout.on('data', (d) => process.stdout.write('[process] ' + d));
  child.stderr.on('data', (d) => process.stdout.write('[process] ' + d));
  child.on('exit', (code) => { console.log('the search process stopped, code ' + code); app.exit(1); });
  const waiting = new Map();
  let next = 0;
  child.on('message', (m) => { const w = waiting.get(m.id); waiting.delete(m.id); if (m.ok) w.resolve(m.result); else w.reject(new Error(m.error.message)); });
  const send = (type, payload) => new Promise((resolve, reject) => { const id = ++next; waiting.set(id, { resolve, reject }); child.postMessage({ id, type, payload }); });
  const memory = () => {
    const m = app.getAppMetrics().find((p) => p.serviceName === 'vect-search' || p.name === 'vect-search').memory;
    return Math.round(m.workingSetSize / 1024) + ' MB (peak ' + Math.round(m.peakWorkingSetSize / 1024) + ' MB)';
  };
  const search = ([text, before, after]) => send('search', { request: { text, before, after, limit: 5, useVectors: true, minSimilarity: null, dictionaries: {} } });
  try {
    child.postMessage({ id: 0, type: 'init', payload: config.init });
    const load = await send('load-package', { slotId: 'p', name: 'package', dir: config.dir });
    const first = await search(searches[0]);
    console.log('first word search works after ' + since() + ' (' + first.words.length + ' words, ' + load.count + ' concepts)');
    console.log('memory without model and vectors: ' + memory());
    const set = await send('set-model', { model: config.model });
    const second = await search(searches[0]);
    console.log('vectors work after ' + since() + ' (model ' + set.model + ', vectors ' + second.vectors + ', ' + JSON.stringify(set.packages.p) + ')');
    console.log('memory with model and vectors: ' + memory());
    const times = [];
    for (const s of searches) {
      const t = performance.now();
      const answer = await search(s);
      times.push(performance.now() - t);
      const show = (list) => list.slice(0, 3).map((r) => r.name + ' [' + r.kind + (r.probability === null ? '' : ' ' + Math.round(r.probability * 100) + '%') + '] ' + r.definition.slice(0, 60)).join(' | ');
      console.log(times.at(-1).toFixed(0) + ' ms  ' + s[1] + '[' + s[0] + ']' + s[2] + '  (' + answer.kind + ', ' + answer.vectors + ')');
      console.log('    words: ' + show(answer.words));
      console.log('    similar: ' + show(answer.similar));
    }
    times.sort((a, b) => a - b);
    console.log('search time: median ' + ((times[4] + times[5]) / 2).toFixed(0) + ' ms, worst ' + times[9].toFixed(0) + ' ms');
    console.log('memory after the searches: ' + memory());
    child.removeAllListeners('exit');
    child.kill();
    app.exit(0);
  } catch (err) {
    console.log('failed: ' + err.message);
    child.removeAllListeners('exit');
    child.kill();
    app.exit(1);
  }
});
`;

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vect-search-check-'));
const mainFile = path.join(temp, 'main.cjs');
fs.writeFileSync(mainFile, main);
const electron = createRequire(path.join(root, 'package.json'))('electron');
const env = { ...process.env, CHECK_USER_DATA: path.join(temp, 'userData') };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, [mainFile], { env, stdio: 'inherit' });
child.on('exit', (code) => {
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  process.exit(code ?? 1);
});
