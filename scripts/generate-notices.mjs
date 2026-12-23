// Generates build-dist/THIRD_PARTY_NOTICES.txt from the production dependency tree (node_modules is the source of truth).
// Run by build:win before electron-builder, which ships the file next to LICENSE (see build.extraResources).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OWN_PACKAGES = new Set(['@1abcdefggs/vect-or-engine']);
const LICENSE_FILE = /^(licen[sc]e|copying|notice)(\..*)?$/i;

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** Finds a package the way Node does: nearest node_modules walking up from the requiring package. */
function locate(name, fromDir) {
  for (let dir = fromDir; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate);
    if (dir === path.dirname(dir)) return null;
  }
}

const licenseOf = (pkg) =>
  typeof pkg.license === 'string' ? pkg.license
    : pkg.license?.type || pkg.licenses?.map((l) => l.type || l).join(' OR ') || 'UNKNOWN';

const found = new Map();
const missing = [];

function visit(name, fromDir) {
  if (isExcluded(name)) return;
  const dir = locate(name, fromDir);
  if (!dir) { missing.push(name); return; }
  const pkg = readJson(path.join(dir, 'package.json'));
  const key = `${pkg.name}@${pkg.version}`;
  if (found.has(key)) return;
  found.set(key, { pkg, dir });
  for (const dep of Object.keys(pkg.dependencies || {})) visit(dep, dir);
  for (const dep of Object.keys(pkg.optionalDependencies || {})) visit(dep, dir);
}

const rootPkg = readJson(path.join(root, 'package.json'));

// Packages that build.files leaves out of the installer ("!**/node_modules/<name>/**/*") are not shipped, so they get no notice
const EXCLUDED = (rootPkg.build?.files || [])
  .map((pattern) => pattern.match(/^!(?:\*\*\/)?node_modules\/(.+?)\/\*\*/)?.[1])
  .filter(Boolean);
const isExcluded = (name) => EXCLUDED.some((prefix) => name === prefix || name.startsWith(`${prefix}/`));
for (const dep of Object.keys(rootPkg.dependencies || {})) {
  if (!OWN_PACKAGES.has(dep)) visit(dep, root);
}

const entries = [...found.values()].sort((a, b) => a.pkg.name.localeCompare(b.pkg.name));
const parts = [
  `Third-party notices for ${rootPkg.name} ${rootPkg.version}`,
  'Generated from the production dependencies in node_modules. Do not edit by hand.',
  '',
  'Electron and Chromium notices ship separately as LICENSE.electron.txt and LICENSES.chromium.html.',
  ''
];

// Editor themes: one entry per theme family, its licence read from the "attribution" object that every theme file carries.
// A file without one fails the build, so a theme cannot ship unlisted.
const themesDir = path.join(root, 'src/renderer/themes');
const familyAttribution = new Map();
for (const file of fs.readdirSync(themesDir).filter((f) => f.endsWith('.json')).sort()) {
  const theme = readJson(path.join(themesDir, file));
  if (!theme.attribution) throw new Error(`Theme file ${file} has no attribution object`);
  const family = file.replace(/\.json$/, '').replace(/\.(light|dark)$/i, '');
  if (!familyAttribution.has(family)) familyAttribution.set(family, theme.attribution);
}
const themeAssets = [...familyAttribution].map(([name, a]) => ({
  name: `Editor color theme ${name} (src/renderer/themes)`,
  license: a.license,
  source: a.source || 'Original to this project',
  note: [a.copyright, a.note].filter(Boolean).join('. ')
}));

// Assets that are not npm packages. Only what is verified in this repository is listed.
const BUNDLED_ASSETS = [
  ...themeAssets,
  {
    // Bundled: a subset of the upstream variable font, built by scripts/icon-font/subset-icon-font.py
    name: 'Material Symbols Outlined (subset: 68 icon glyphs, src/renderer/assets/fonts/material-symbols-outlined.subset.woff2)',
    license: 'Apache-2.0',
    source: 'https://github.com/google/material-design-icons',
    note: 'Modified: subsetted to the icons in scripts/icon-font/icon-names.txt, FILL and GRAD pinned to 0. Full licence text follows.',
    licenseFile: 'src/renderer/assets/fonts/LICENSE-MaterialSymbols.txt'
  },
  {
    name: 'Part-of-speech model for English and query matrices (resources/search/pos-en.bin, *.f16)',
    license: 'SemCor 3.0 (Princeton University licence)',
    source: 'Trained on SemCor 3.0; the query matrices also on the example sentences of Open English WordNet',
    note: 'Model weights made for this project; no text of the corpus is included. Full licence text of the corpus follows.',
    licenseFile: 'resources/search/LICENSE-SemCor.txt'
  },
];

parts.push('='.repeat(78), 'Bundled and runtime-loaded assets', '');
for (const asset of BUNDLED_ASSETS) {
  parts.push(`- ${asset.name}`, `  License: ${asset.license}`, `  Source: ${asset.source}`, `  ${asset.note}`, '');
  if (asset.licenseFile) {
    const text = fs.readFileSync(path.join(root, asset.licenseFile), 'utf8').trim();
    parts.push('='.repeat(78), `${asset.name.split(' (')[0]} license text (${asset.licenseFile})`, '', text, '');
  }
}

for (const { pkg, dir } of entries) {
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || pkg.homepage || '';
  parts.push('='.repeat(78), `${pkg.name} ${pkg.version}`, `License: ${licenseOf(pkg)}`);
  if (repo) parts.push(`Source: ${repo.replace(/^git\+/, '')}`);
  parts.push('');
  const files = fs.readdirSync(dir).filter((f) => LICENSE_FILE.test(f) && fs.statSync(path.join(dir, f)).isFile());
  if (files.length === 0) parts.push('(no license file in the package; the license is the SPDX identifier above)', '');
  for (const f of files) parts.push(fs.readFileSync(path.join(dir, f), 'utf8').trim(), '');
}

const outDir = path.join(root, 'build-dist');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'THIRD_PARTY_NOTICES.txt'), parts.join('\n'), 'utf8');

const unknown = entries.filter(({ pkg }) => licenseOf(pkg) === 'UNKNOWN').map(({ pkg }) => pkg.name);
console.log(`Notices: ${entries.length} packages written to build-dist/THIRD_PARTY_NOTICES.txt`);
if (missing.length) console.warn(`Not installed (skipped): ${[...new Set(missing)].join(', ')}`);
if (unknown.length) console.warn(`No license declared: ${unknown.join(', ')}`);
