import { lstatSync, mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const lockPair = ['package.json', 'package-lock.json', 'bun.lock'];

function run(command, args, env) {
  const label = [command === process.execPath ? 'node' : command, ...args].join(' ');
  console.log('\n> ' + label);
  // Windows npm is a .cmd launcher; the arguments here are fixed by this script.
  const result = spawnSync(command, args, {
    cwd: root, stdio: 'inherit', env, shell: process.platform === 'win32' && command === 'npm',
  });
  if (result.error) throw new Error(label + ': ' + result.error.message);
  if (result.status !== 0) throw new Error(label + ' failed (' + (result.status ?? result.signal ?? 'unknown') + ')');
  console.log('PASS ' + label);
}

function requireLocalDirectoryOrMissing(path) {
  let stat;
  try { stat = lstatSync(path); } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(path + ' must be a real directory, not a junction, symlink, or file. Use an isolated checkout.');
  }
}

function verify(mode) {
  run(process.execPath, ['scripts/check-release-lockfiles.mjs'], process.env);
  if (mode === '--preflight') {
    console.log('\nPREFLIGHT ONLY: npm root lock matches and Bun lock exists. Install, frozen Bun validation, lint, tests, and production build were not run.');
    return;
  }

  const expectedNode = readFileSync(join(root, '.node-version'), 'utf8').trim();
  if (process.versions.node !== expectedNode) {
    throw new Error('Release verification requires Node ' + expectedNode + ' from .node-version; found ' + process.versions.node + '. Switch Node and rerun, or use --preflight for a no-install check.');
  }
  const baseline = lockPair.map((name) => readFileSync(join(root, name)));
  const cache = join(root, '.intendant-cache');
  const temp = join(cache, 'tmp');
  const npmCache = join(cache, 'npm');
  const bunCache = join(cache, 'bun');
  for (const path of [join(root, 'node_modules'), cache, temp, npmCache, bunCache, join(root, 'dist'), join(root, '.wrangler')]) {
    requireLocalDirectoryOrMissing(path);
  }
  mkdirSync(temp, { recursive: true });
  const env = { ...process.env, npm_config_cache: npmCache, BUN_INSTALL_CACHE_DIR: bunCache, XDG_CACHE_HOME: cache, TEMP: temp, TMP: temp, TMPDIR: temp };
  const npm = (...args) => run('npm', args, env);
  try {
    npm('run', 'check:release-lockfiles');
    npm('ci', '--include=dev');
    run(process.execPath, [
      '--test',
      'scripts/check-cloudflare-quota.test.mjs',
      'scripts/check-dashboard-budget.test.mjs',
      'scripts/agent-route.test.mjs',
      'scripts/verify-development.test.mjs',
      'scripts/pages-publication-adapter.test.mjs',
    ], env);
    npm('run', 'lint', '--', '--max-warnings=0', '--ignore-pattern', '.intendant-cache/');
    // Serial fixture startup avoids Windows Miniflare port and cold-start contention.
    const workers = process.platform === 'win32' ? 1 : 3;
    npm('test', '--', '--maxWorkers=' + workers, '--hookTimeout=45000', '--exclude', '**/.intendant-cache/**', '--reporter=dot');
    const buildEnv = { ...env, NODE_ENV: 'production' };
    run('npm', ['run', 'build'], buildEnv);
    run('npm', ['run', 'build:community-gateway'], buildEnv);
  } finally {
    const changed = lockPair.filter((name, i) => !baseline[i].equals(readFileSync(join(root, name))));
    if (changed.length) throw new Error('Verification changed protected dependency files: ' + changed.join(', ') + '. Review the diff; nothing was restored automatically.');
  }
  console.log('\nLOCAL RELEASE CHECKS PASSED. No remote CI, deployment, or live Discord delivery verified.');
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--help') {
  console.log('node scripts/verify-development.mjs [--preflight | --release]\nDefault: --preflight. --release runs a clean install, tests, and builds in an isolated checkout.');
} else if (args.length > 1 || args.length === 1 && !['--preflight', '--release'].includes(args[0])) {
  console.error('Usage: node scripts/verify-development.mjs [--preflight | --release]');
  process.exitCode = 2;
} else {
  try {
    verify(args[0] ?? '--preflight');
  } catch (error) {
    console.error('\nVERIFICATION NOT COMPLETE: ' + error.message);
    process.exitCode = 1;
  }
}
