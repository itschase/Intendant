import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const cache = join(checkout, '.intendant-cache');

function withFixture(callback) {
  mkdirSync(cache, { recursive: true });
  if (lstatSync(cache).isSymbolicLink()) throw new Error('Use a local .intendant-cache directory for test fixtures.');
  const root = mkdtempSync(join(cache, 'verification-fixture-'));
  try {
    const scripts = join(root, 'scripts');
    mkdirSync(scripts);
    for (const name of ['verify-development.mjs', 'check-release-lockfiles.mjs']) {
      writeFileSync(join(scripts, name), readFileSync(join(checkout, 'scripts', name)));
    }
    writeFileSync(join(root, '.node-version'), process.versions.node + '\n');
    const manifest = { dependencies: { example: '^1.0.0' } };
    writeFileSync(join(root, 'package.json'), JSON.stringify(manifest));
    writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ packages: { '': manifest } }));
    const run = (...args) => spawnSync(process.execPath, ['scripts/verify-development.mjs', ...args], {
      cwd: root, encoding: 'utf8',
    });
    callback(root, run);
  } finally {
    const relativePath = relative(cache, root);
    if (!relativePath.startsWith('verification-fixture-') || relativePath.includes(sep)) throw new Error('Unsafe verification fixture path.');
    rmSync(root, { recursive: true, force: true });
  }
}

test('preflight never claims a build and refuses missing or empty Bun lockfiles', () => withFixture((root, run) => {
  const missing = run('--preflight');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /bun\.lock/);
  const bun = join(root, 'bun.lock');
  writeFileSync(bun, '');
  const empty = run('--preflight');
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /bun\.lock is empty/);

  // Presence only in this mode: frozen installation is intentionally not attempted.
  writeFileSync(bun, 'synthetic placeholder');
  const present = run('--preflight');
  assert.equal(present.status, 0);
  assert.match(present.stdout, /PREFLIGHT ONLY:.*production build were not run/);
  assert.doesNotMatch(present.stdout, /LOCAL RELEASE CHECKS PASSED/);
}));

test('release checks stop before installing when npm lock has drifted', () => withFixture((root, run) => {
  writeFileSync(join(root, 'bun.lock'), 'synthetic placeholder');
  writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ packages: { '': { dependencies: { example: '^2.0.0' } } } }));
  const result = run('--release');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /package-lock\.json does not match package\.json/);
  assert.doesNotMatch(result.stdout, /\bci --include=dev/);
}));

test('unrecognized modes fail instead of running installs', () => withFixture((_root, run) => {
  const result = run('--preview');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage:/);
}));

test('release verification refuses shared dependency directories', () => withFixture((root, run) => {
  writeFileSync(join(root, 'bun.lock'), 'synthetic placeholder');
  const shared = join(root, 'shared-dependencies');
  mkdirSync(shared);
  writeFileSync(join(shared, 'keep.txt'), 'must remain untouched');
  symlinkSync(shared, join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const result = run('--release');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /must be a real directory/);
  assert.doesNotMatch(result.stdout, /\bci --include=dev/);
  assert.equal(readFileSync(join(shared, 'keep.txt'), 'utf8'), 'must remain untouched');
}));

test('release verification requires the pinned Node version; preflight does not', () => withFixture((root, run) => {
  writeFileSync(join(root, '.node-version'), '0.0.0\n');
  writeFileSync(join(root, 'bun.lock'), 'synthetic placeholder');
  const release = run('--release');
  assert.equal(release.status, 1);
  assert.match(release.stderr, /requires Node 0\.0\.0 from \.node-version/);
  assert.doesNotMatch(release.stdout, /\bci --include=dev/);
  assert.equal(run('--preflight').status, 0);
}));
