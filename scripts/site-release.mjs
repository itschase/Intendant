#!/usr/bin/env node
/**
 * Independent offline public site release & disaster-recovery CLI.
 * Usage:
 *   node scripts/site-release.mjs export --input site-bundle.json --out ./dist-public --live-origin https://app.example.com
 *   node scripts/site-release.mjs verify --dir ./dist-public
 *   node scripts/site-release.mjs rehost-check --dir ./dist-public --primary https://example.com --fallback https://fallback.pages.dev
 *   node scripts/site-release.mjs restore --dir ./dist-public --out ./restored-site-bundle.json
 */
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';

// Native Node strips TS types but requires explicit relative extensions. Scope
// this resolver to our compiler graph; no loader, dependency or Vite required.
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const candidate = new URL(specifier + '.ts', context.parentURL);
    if (candidate.protocol === 'file:' && candidate.pathname.includes('/shared/') && existsSync(candidate)) {
      return nextResolve(candidate.href, context);
    }
  }
  return nextResolve(specifier, context);
} });

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const val = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : 'true';
      opts[key] = val;
    }
  }
  return { command, opts };
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function artifactPath(root, path) {
  if (typeof path !== 'string' || !path || path.includes('\\') || path.includes(':') || path.startsWith('/') || path.split('/').some(p => p === '..' || p === '.')) throw new Error('Unsafe artifact path.');
  const full = resolve(root, path);
  const rel = relative(root, full);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Artifact escapes output directory.');
  let cursor = root;
  for (const part of ['', ...path.split('/')]) {
    if (part) cursor = join(cursor, part);
    if (existsSync(cursor) && lstatSync(cursor).isSymbolicLink()) throw new Error('Artifact paths cannot contain symbolic links.');
  }
  return full;
}

export async function exportStaticBundleFromFile(params) {
  const { inputPath, outDir, liveOrigin, primaryOrigin, fallbackOrigin } = params;
  const raw = JSON.parse(readFileSync(resolve(inputPath), 'utf8'));
  if (!raw || !raw.site || !Array.isArray(raw.pages)) {
    throw new Error('Input bundle JSON must contain site and pages fields.');
  }

  // Dynamically load shared compiler via Vite/tsx if run via tsx, or fallback lightweight verification
  const absOut = resolve(outDir);
  if (existsSync(absOut) && readdirSync(absOut).length) throw new Error('Export requires an empty output directory to exclude stale/private files.');
  mkdirSync(absOut, { recursive: true });

  // Use ts/tsx or precompiled JS helper when exporting directly from bundle JSON
  const { buildStaticSiteArtifacts } = await import('../shared/site-static-build.ts');
  const mediaList = [];
  if (Array.isArray(raw.mediaFiles)) {
    for (const m of raw.mediaFiles) {
      if (m?.asset?.id && typeof m.base64 === 'string') {
        mediaList.push({ asset: m.asset, bytes: Buffer.from(m.base64, 'base64') });
      }
    }
  }

  const built = await buildStaticSiteArtifacts({
    site: raw.site,
    pages: raw.pages.map((p) => ({
      id: p.id,
      slug: p.slug,
      status: p.status ?? 'published',
      systemKey: p.systemKey ?? null,
      draftRevision: p.revisionNumber ?? 1,
      publishedRevisionNumber: p.revisionNumber ?? 1,
      doc: p.doc,
    })),
    redirects: Array.isArray(raw.redirects) ? raw.redirects : [],
    media: mediaList,
    revisionTag: raw.revisionTag ?? `cli-${new Date().toISOString().slice(0, 10)}`,
    createdAt: raw.createdAt ?? new Date().toISOString(),
    liveAppOrigin: liveOrigin ?? raw.liveAppOrigin ?? null,
    primaryOrigin: primaryOrigin ?? raw.primaryOrigin ?? null,
    fallbackOrigin: fallbackOrigin ?? raw.fallbackOrigin ?? null,
  });

  for (const [relPath, bytes] of built.files.entries()) {
    const dest = artifactPath(absOut, relPath);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, bytes);
  }
  return built.manifest;
}

export function verifyStaticOutputDirectory(dir) {
  const absDir = resolve(dir);
  const manifestPath = join(absDir, 'release-manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`Missing release-manifest.json in ${absDir}`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const errors = [];
  const inventory = JSON.parse(readFileSync(join(absDir, 'artifact-integrity.json'), 'utf8'));
  if (inventory.revisionTag !== manifest.revisionTag || !Array.isArray(inventory.files) || !inventory.files.length) throw new Error('Invalid artifact integrity inventory.');
  const expectedPaths = new Set(['artifact-integrity.json']);
  for (const item of inventory.files) {
    if (/(?:^|\/)(?:functions(?:\/|$)|_worker(?:\.|$)|_routes\.json(?:\/|$))/i.test(item.path) || /\.(?:[cm]?js|map|wasm)$/i.test(item.path)) {
      errors.push(`Executable or private build artifact is forbidden in the static package: ${item.path}`);
    }
    const file = artifactPath(absDir, item.path);
    if (expectedPaths.has(item.path)) throw new Error('Duplicate artifact integrity path.');
    expectedPaths.add(item.path);
    if (!existsSync(file)) { errors.push(`Missing artifact: ${item.path}`); continue; }
    const bytes = readFileSync(file);
    if (bytes.length !== item.byteSize || sha256(bytes) !== item.sha256) errors.push(`Integrity mismatch: ${item.path}`);
  }
  const inspectFiles = (cur) => {
    for (const name of readdirSync(cur)) {
      const full = join(cur, name);
      if (lstatSync(full).isSymbolicLink()) { errors.push(`Symbolic link is forbidden in the static package: ${name}`); continue; }
      if (statSync(full).isDirectory()) inspectFiles(full);
      else if (!expectedPaths.has(relative(absDir, full).replaceAll('\\', '/'))) errors.push(`Unlisted artifact: ${relative(absDir, full)}`);
    }
  };
  inspectFiles(absDir);

  for (const route of manifest.routes ?? []) {
    const file = artifactPath(absDir, route.filePath);
    if (!existsSync(file)) {
      errors.push(`Missing route artifact: ${route.filePath}`);
      continue;
    }
    const content = readFileSync(file);
    const actualHash = sha256(content);
    if (actualHash !== route.sha256) {
      errors.push(`Hash mismatch for ${route.filePath}: expected ${route.sha256}, got ${actualHash}`);
    }
    const html = content.toString('utf8');
    if (/<script\b/i.test(html)) {
      errors.push(`Unexpected <script> tag found inside static output ${route.filePath}`);
    }
    if (/MASTER_ADMINISTRATOR|TURNSTILE_SECRET_KEY|CF_PAGES_DEPLOY_TOKEN|DISCORD_BOT_TOKEN/i.test(html)) {
      errors.push(`Forbidden secret token reference found inside ${route.filePath}`);
    }
  }

  for (const asset of manifest.assets ?? []) {
    const clean = asset.publicPath.replace(/^\/+/, '');
    const file = artifactPath(absDir, clean);
    if (!existsSync(file)) {
      errors.push(`Missing asset artifact: ${clean}`);
      continue;
    }
    const actualHash = sha256(readFileSync(file));
    if (actualHash !== asset.sha256) {
      errors.push(`Asset hash mismatch for ${clean}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    manifest,
  };
}

export function checkRehostOrigins(dir, options = {}) {
  const verified = verifyStaticOutputDirectory(dir);
  if (!verified.ok) {
    return verified;
  }
  const absDir = resolve(dir);
  const errors = [...verified.errors];
  const badRefs = [];

  function walk(cur) {
    for (const name of readdirSync(cur)) {
      const full = join(cur, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.html')) {
        const html = readFileSync(full, 'utf8');
        if (options.blockedOrigin && html.includes(options.blockedOrigin)) {
          badRefs.push(`${full} still references blocked origin ${options.blockedOrigin}`);
        }
      }
    }
  }
  walk(absDir);
  return {
    ok: errors.length === 0 && badRefs.length === 0,
    errors: [...errors, ...badRefs],
    manifest: verified.manifest,
  };
}

export function restoreBundleFromStaticDirectory(dir, outPath) {
  const absDir = resolve(dir);
  const bundlePath = join(absDir, 'site-bundle.json');
  if (!existsSync(bundlePath)) {
    throw new Error(`Missing site-bundle.json in ${absDir}`);
  }
  const verified = verifyStaticOutputDirectory(absDir);
  if (!verified.ok) {
    throw new Error(`Cannot restore from unverified directory:\n${verified.errors.join('\n')}`);
  }
  const bundleRaw = readFileSync(bundlePath, 'utf8');
  JSON.parse(bundleRaw);
  writeFileSync(resolve(outPath), bundleRaw, 'utf8');
  return { ok: true, outPath: resolve(outPath) };
}

async function main() {
  const { command, opts } = parseArgs(process.argv.slice(2));
  if (command === 'export') {
    if (!opts.input || !opts.out) {
      console.error('Usage: site-release.mjs export --input <bundle.json> --out <dir>');
      process.exit(2);
    }
    const manifest = await exportStaticBundleFromFile({
      inputPath: opts.input,
      outDir: opts.out,
      liveOrigin: opts['live-origin'],
      primaryOrigin: opts.primary,
      fallbackOrigin: opts.fallback,
    });
    console.log(`Exported ${manifest.routes.length} routes and ${manifest.assets.length} assets (${manifest.revisionTag}).`);
    return;
  }

  if (command === 'verify') {
    if (!opts.dir) {
      console.error('Usage: site-release.mjs verify --dir <dir>');
      process.exit(2);
    }
    const res = verifyStaticOutputDirectory(opts.dir);
    if (!res.ok) {
      console.error('Verification failed:\n' + res.errors.join('\n'));
      process.exit(1);
    }
    console.log(`Verified ${res.manifest.routes.length} routes and ${res.manifest.assets.length} assets (${res.manifest.contentHash.slice(0, 12)}).`);
    return;
  }

  if (command === 'rehost-check') {
    if (!opts.dir) {
      console.error('Usage: site-release.mjs rehost-check --dir <dir> [--blocked-origin https://...]');
      process.exit(2);
    }
    const res = checkRehostOrigins(opts.dir, { blockedOrigin: opts['blocked-origin'] });
    if (!res.ok) {
      console.error('Rehost check failed:\n' + res.errors.join('\n'));
      process.exit(1);
    }
    console.log(`Rehost check passed cleanly (${res.manifest.revisionTag}).`);
    return;
  }

  if (command === 'restore') {
    if (!opts.dir || !opts.out) {
      console.error('Usage: site-release.mjs restore --dir <dir> --out <bundle.json>');
      process.exit(2);
    }
    const res = restoreBundleFromStaticDirectory(opts.dir, opts.out);
    console.log(`Restored portable site bundle to ${res.outPath}`);
    return;
  }

  console.error('Commands: export | verify | rehost-check | restore');
  process.exit(2);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
