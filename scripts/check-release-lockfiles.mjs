import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'));
const bunLock = readFileSync(new URL('../bun.lock', import.meta.url), 'utf8');
if (!bunLock.trim()) throw new Error('bun.lock is empty. Restore the known-good lock or regenerate both locks from the final manifest.');
const manifest = read('package.json');
const npmRoot = read('package-lock.json').packages?.[''];
const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

if (!npmRoot) throw new Error('package-lock.json has no root package. Rebuild it from package.json.');
const mismatches = [];
for (const section of sections) {
  const expected = manifest[section] ?? {};
  const actual = npmRoot[section] ?? {};
  for (const name of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    if (expected[name] !== actual[name]) mismatches.push(section + ': ' + name);
  }
}
if (mismatches.length) {
  throw new Error('package-lock.json does not match package.json: ' + mismatches.join(', ') +
    '. Regenerate both lockfiles from the final manifest; do not hand-edit them.');
}
console.log('npm lockfile matches package.json.');
