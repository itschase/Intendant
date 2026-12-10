#!/usr/bin/env node
// Read-only external verification: no deployment credential or Worker budget.
import './site-release.mjs';
import { verifyStaticOutputDirectory } from './site-release.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { verifyStaticTarget } from '../shared/site-target-verification.ts';

const args = process.argv.slice(2);
const option = key => { const i = args.indexOf(key); return i >= 0 ? args[i + 1] : undefined; };
try {
  const dir = option('--dir'); const primary = option('--primary'); const fallback = option('--fallback'); const out = option('--out');
  if (!dir || !primary || !fallback || primary === fallback) throw new Error('Usage: node scripts/site-targets.mjs --dir <verified-directory> --primary <https-origin> --fallback <https-origin> [--out receipt.json]');
  const verified = verifyStaticOutputDirectory(dir);
  if (!verified.ok) throw new Error(verified.errors.join('\n'));
  const root = resolve(dir);
  const inventory = JSON.parse(readFileSync(join(root, 'artifact-integrity.json'), 'utf8'));
  const files = new Map(inventory.files.map(item => [item.path, new Uint8Array(readFileSync(join(root, item.path)))]));
  files.set('artifact-integrity.json', new Uint8Array(readFileSync(join(root, 'artifact-integrity.json'))));
  const targets = [];
  for (const origin of [primary, fallback]) targets.push(await verifyStaticTarget({ origin, files, manifest: verified.manifest }));
  const receipt = { schemaVersion: 1, kind: 'static-readback-only', targets };
  if (out) writeFileSync(resolve(out), JSON.stringify(receipt, null, 2));
  console.log(JSON.stringify(receipt, null, 2));
} catch (error) { console.error(error instanceof Error ? error.message : 'Static verification failed.'); process.exitCode = 1; }
