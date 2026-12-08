import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const retiredSource = `
import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../types';
export class AnnouncementGateway extends DurableObject<Env> {
  health() { return { ready: false, reason: 'managed_receiver_retired' }; }
  serviceTick() {}
  wakeForEnabledRule() {}
  async alarm() { await this.ctx.storage.deleteAlarm(); }
}
`;

function tokens(source) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, source);
  const values = [];
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    values.push(kind === ts.SyntaxKind.StringLiteral ? scanner.getTokenValue() : scanner.getTokenText());
  }
  return JSON.stringify(values);
}

function same(value, expected) {
  if (Array.isArray(expected)) return Array.isArray(value) && value.length === expected.length
    && expected.every((entry, index) => same(value[index], entry));
  if (expected && typeof expected === 'object') return value && typeof value === 'object'
    && !Array.isArray(value) && Object.keys(value).length === Object.keys(expected).length
    && Object.entries(expected).every(([key, entry]) => same(value[key], entry));
  return value === expected;
}

export function quotaViolations(config, workerSources) {
  const errors = [];
  if (config.main !== 'worker/production.ts' || Object.keys(config.env ?? {}).length) {
    errors.push('Review any production entry point or additional Wrangler environment before release.');
  }
  if (config.vars?.COMMUNITY_ANNOUNCEMENTS_ENABLED !== undefined && config.vars.COMMUNITY_ANNOUNCEMENTS_ENABLED !== 'false') {
    errors.push('Announcements must be off in the default production configuration until the external receiver is verified.');
  }
  if (!same(config.triggers?.crons ?? [], ['25 6 * * *', '2,7,12,17,22,27,32,37,42,47,52,57 * * * *'])) {
    errors.push('Only the documented Creator Hub and bounded YouTube cron triggers may run in production; any other trigger needs an account-wide usage budget.');
  }
  if (!same(config.durable_objects, {
    bindings: [{ name: 'ANNOUNCEMENT_GATEWAY', class_name: 'AnnouncementGateway' }],
    code_update_strategy: { mode: 'immediate' },
  }) || !same(config.migrations, [
    { tag: 'announcements-gateway-v1', new_sqlite_classes: ['AnnouncementGateway'] },
  ])) {
    errors.push('Production permits only the retired Gateway binding and its existing migration.');
  }
  if (tokens(workerSources.get('lib/announcement-gateway.ts') ?? '') !== tokens(retiredSource)) {
    errors.push('The retired Gateway may only report unavailable, no-op, and clear a legacy alarm. Keep the live Discord connection outside Durable Objects.');
  }
  const flags = config.compatibility_flags ?? [];
  const permitsRedirectError = !flags.includes('no_fetch_redirect_error') &&
    (flags.includes('fetch_redirect_error') ||
      (typeof config.compatibility_date === 'string' && config.compatibility_date >= '2026-12-22'));
  for (const [path, source] of workerSources) {
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
    let blockedReference = false;
    let incompatibleRedirect = false;
    function visit(node) {
      if (!permitsRedirectError && ts.isPropertyAssignment(node) &&
          (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) && node.name.text === 'redirect' &&
          ts.isStringLiteralLike(node.initializer) && node.initializer.text === 'error') {
        incompatibleRedirect = true;
      }
      if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
        (node.text === 'ANNOUNCEMENT_GATEWAY' || node.text === 'AnnouncementGateway')) {
        const declaredBinding = path === 'types.ts' && ts.isPropertySignature(node.parent) && node.parent.name === node;
        const typeReference = path === 'types.ts' && (ts.isTypeReferenceNode(node.parent) ||
          (ts.isImportSpecifier(node.parent) && node.parent.parent.parent.isTypeOnly));
        const inertDefinition = path === 'lib/announcement-gateway.ts';
        const deployedExport = path === 'production.ts' && ts.isExportSpecifier(node.parent)
          && node.parent.parent.parent.moduleSpecifier?.text === './lib/announcement-gateway';
        if (!declaredBinding && !typeReference && !inertDefinition && !deployedExport) blockedReference = true;
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
    if (blockedReference) errors.push(path + ': do not call or rewire the retired Gateway binding.');
    if (incompatibleRedirect) errors.push(path + ': redirect error mode is unavailable on this Workers compatibility date. Use manual and reject non-OK responses.');
  }
  return errors;
}

export function checkQuotaRelease(root) {
  const raw = readFileSync(resolve(root, 'wrangler.jsonc'), 'utf8');
  const parsed = ts.parseConfigFileTextToJson('wrangler.jsonc', raw);
  if (parsed.error || !parsed.config || typeof parsed.config !== 'object') {
    return ['Unable to parse production Wrangler configuration.'];
  }
  const workerSources = new Map();
  function readDir(dir, prefix = '') {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = resolve(dir, entry.name);
      const name = prefix + entry.name;
      if (entry.isDirectory()) readDir(path, name + '/');
      else if (/\.[cm]?[jt]sx?$/.test(entry.name)) workerSources.set(name, readFileSync(path, 'utf8'));
    }
  }
  readDir(resolve(root, 'worker'));
  return quotaViolations(parsed.config, workerSources);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const failures = checkQuotaRelease(fileURLToPath(new URL('../', import.meta.url)));
  if (failures.length) {
    console.error('Cloudflare usage gate blocked the build:\n' + failures.map(reason => '- ' + reason).join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Cloudflare usage gate passed: bounded Creator Hub and YouTube alert triggers; no callable Intendant Durable Object gateway.');
  }
}
