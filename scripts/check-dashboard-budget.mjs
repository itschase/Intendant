import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import ts from 'typescript';

export const dashboardBudget = { bytes: 680_000, gzipBytes: 195_000 };
const origin = 'https://intendant-build.invalid';

function attribute(tag, key) {
  return new RegExp('\\b' + key + '\\s*=\\s*["\']([^"\']+)["\']', 'i').exec(tag)?.[1];
}

function localModule(specifier, from = '/') {
  const url = new URL(specifier, origin + from);
  if (url.origin !== origin || url.search || url.hash || !/^\/assets\/[A-Za-z0-9_.-]+\.m?js$/.test(url.pathname)) {
    throw new Error('Initial dashboard includes an unmeasured JavaScript module: ' + specifier);
  }
  return url.pathname;
}

export function measureDashboardScripts(html, readAsset) {
  const tags = html.match(/<(?:script|link)\b[^>]*>/gi) ?? [];
  const entries = tags.filter((tag) => /^<script\b/i.test(tag) && attribute(tag, 'type') === 'module')
    .map((tag) => attribute(tag, 'src')).filter(Boolean);
  if (!entries.length) throw new Error('No production dashboard entry script found.');
  const preloads = tags.filter((tag) => /^<link\b/i.test(tag) && attribute(tag, 'rel') === 'modulepreload')
    .map((tag) => attribute(tag, 'href')).filter(Boolean);
  const work = [...entries, ...preloads].map((specifier) => localModule(specifier));
  const seen = new Set();
  let bytes = 0;
  let gzipBytes = 0;
  for (const path of work) {
    if (seen.has(path)) continue;
    seen.add(path);
    const source = readAsset(path);
    bytes += source.length;
    gzipBytes += gzipSync(source).length;
    const file = ts.createSourceFile(path, source.toString('utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    for (const statement of file.statements) {
      if (!(ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))) continue;
      const specifier = statement.moduleSpecifier;
      if (specifier && ts.isStringLiteralLike(specifier)) work.push(localModule(specifier.text, path));
    }
  }
  return { bytes, gzipBytes, files: [...seen] };
}

export function checkDashboardBudget(actual, budget = dashboardBudget) {
  if (actual.bytes > budget.bytes || actual.gzipBytes > budget.gzipBytes) {
    throw new Error(`Dashboard initial JS ${actual.bytes} bytes / ${actual.gzipBytes} gzip bytes; budget ${budget.bytes} / ${budget.gzipBytes}. Move route-only work off startup or review the budget before raising it.`);
  }
}

export function checkExactPreviewBootstrap(root, listAssets = readdirSync, readAsset = readFileSync) {
  const folder = resolve(root, 'assets');
  const entries = listAssets(folder).filter(name => /^banner-exact\.worker-[\w-]+\.js$/.test(name));
  if (entries.length !== 1) throw new Error('Expected one compiled exact banner preview worker.');
  const bytes = readAsset(resolve(folder, entries[0]));
  const gzipBytes = gzipSync(bytes).length;
  if (bytes.length > 150_000 || gzipBytes > 45_000) {
    throw new Error('Exact banner preview startup embedded too much data. Keep font atlases lazy.');
  }
  return { bytes: bytes.length, gzipBytes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../dist/client/', import.meta.url));
  const actual = measureDashboardScripts(readFileSync(resolve(root, 'index.html'), 'utf8'),
    (path) => readFileSync(resolve(root, '.' + path)));
  checkDashboardBudget(actual);
  const exact = checkExactPreviewBootstrap(root);
  console.log('Exact banner preview startup: '+exact.bytes+' bytes / '+exact.gzipBytes+' gzip bytes (excludes on-demand fonts and codec).');
  console.log(`Dashboard initial JS: ${actual.bytes} bytes / ${actual.gzipBytes} gzip bytes (${actual.files.length} scripts).`);
}
