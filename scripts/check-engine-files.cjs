// electron-builder beforePack hook (build.beforePack in package.json).
// WHY: a missing native module does not fail packaging by itself; the app would ship without search or linting.
const fs = require('node:fs');
const path = require('node:path');

// WHY here: electron-builder only logs a missing extra resource, and the app would ship without its licence notices
const NOTICES = 'build-dist/THIRD_PARTY_NOTICES.txt';

const REQUIRED = ['vect-engine-v4.win32-x64-msvc.node', 'vect-or-engine.win32-x64-msvc.node'];

exports.default = async function checkEngineFiles(context) {
  // WHY the package folder: build.extraResources copies the modules from here
  const dir = path.join(context.packager.projectDir, 'node_modules/@1abcdefggs/vect-or-engine');
  const missing = REQUIRED.filter((name) => !fs.existsSync(path.join(dir, name)));
  if (missing.length) throw new Error(`Engine package is missing ${missing.join(', ')} in ${dir}`);
  if (!fs.existsSync(path.join(context.packager.projectDir, NOTICES))) throw new Error(`${NOTICES} is missing: run npm run notices`);
  // WHY here: a missing dictionary folder is only logged too
  const list = path.join(context.packager.projectDir, 'resources/bundled-dictionaries.json');
  for (const { folder } of fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')) : []) {
    const manifest = `build-dist/dictionaries/${folder}/manifest.json`;
    if (!fs.existsSync(path.join(context.packager.projectDir, manifest))) throw new Error(`${manifest} is missing: run npm run dictionaries`);
  }
};
