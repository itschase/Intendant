import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { checkQuotaRelease, quotaViolations } from './check-cloudflare-quota.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = ts.parseConfigFileTextToJson('wrangler.jsonc', readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')).config;
const legacyPath = 'lib/announcement-gateway.ts';
const sources = new Map([[legacyPath, readFileSync(new URL('../worker/' + legacyPath, import.meta.url), 'utf8')]]);

test('allows the actual checked-in production tree', () => {
  assert.deepEqual(checkQuotaRelease(root), []);
});
test('blocks a reconnect, a recurring alarm, or additional runtime code in the retired gateway', () => {
  for (const code of [
    'wakeForEnabledRule() { new WebSocket("wss://gateway.discord.gg"); }',
    'wakeForEnabledRule() { this.ctx.storage.setAlarm(1); }',
    'wakeForEnabledRule() { this.serviceTick(); }',
  ]) {
    const changed = new Map(sources);
    changed.set(legacyPath, sources.get(legacyPath).replace('wakeForEnabledRule() {}', code));
    assert.match(quotaViolations(config, changed).join('\n'), /retired Gateway may only/);
  }
});
test('blocks reattaching the binding via a route or bracket lookup', () => {
  for (const source of ['env.ANNOUNCEMENT_GATEWAY.get(id)', 'env["ANNOUNCEMENT_GATEWAY"].get(id)']) {
    const changed = new Map(sources).set('routes/reconnect.ts', source);
    assert.match(quotaViolations(config, changed).join('\n'), /do not call or rewire/);
  }
});
test('blocks scheduler, default activation, migration, entry point, and extra environment drift', () => {
  for (const [override, reason] of [
    [{ triggers: { crons: ['* * * * *'] } }, /cron triggers/],
    [{ vars: { COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true' } }, /must be off/],
    [{ durable_objects: { bindings: [...config.durable_objects.bindings, { name: 'NEW_GATEWAY', class_name: 'NewGateway' }] } }, /only the retired Gateway binding/],
    [{ migrations: [...config.migrations, { tag: 'new', new_sqlite_classes: ['NewGateway'] }] }, /only the retired Gateway binding/],
    [{ main: 'worker/other.ts' }, /entry point/],
    [{ env: { other: {} } }, /additional Wrangler environment/],
  ]) assert.match(quotaViolations({ ...config, ...override }, sources).join('\n'), reason);
});
