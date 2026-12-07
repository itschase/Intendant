import { readdir, readFile } from 'node:fs/promises';
import { URL as NodeURL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { buildRolePanelMessage, parseRolePanelSettings, planRolePanelSelection, type RolePanelSettings } from '../shared/role-panels';
import type { FetchLike } from '../worker/lib/discord-api';
import { handleDiscordInteraction } from '../worker/routes/interactions';
import type { Env } from '../worker/types';

const guild = '190000000000000001', channel = '190000000000000002', message = '190000000000000003';
const member = '280000000000000001', owner = '280000000000000002', bot = '280000000000000003';
const main = '280000000000000004', second = '280000000000000005', unrelated = '280000000000000006', botRole = '280000000000000007';
const panelId = 'a'.repeat(32), revision = 'b'.repeat(32);
const settings: RolePanelSettings = {
  channelId: channel, title: 'Events', description: '', layout: 'buttons', mode: 'one', prerequisiteRoleId: null,
  options: [{ roleId: main, label: 'Main events' }, { roleId: second, label: 'Other events' }],
};
const timestampSnowflake = (ms: number) => (BigInt(ms - 1_420_070_400_000) << 22n).toString();
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('');

it('bounds component IDs, allows an empty dropdown choice, and rejects duplicates and invalid inputs', () => {
  const many = { ...settings, layout: 'select', mode: 'many' } as const;
  expect(parseRolePanelSettings({ ...settings, options: [settings.options[0], settings.options[0]] })).toBeNull();
  expect(parseRolePanelSettings({ ...settings, prerequisiteRoleId: main })).toBeNull();
  expect(planRolePanelSelection({ ...settings, prerequisiteRoleId: unrelated }, '0', undefined, [])).toBeNull();
  expect(planRolePanelSelection(many, 's', [unrelated], [])).toBeNull();
  expect(planRolePanelSelection(many, 's', [], [main, unrelated])).toEqual({ add: [], remove: [main] });
  expect(planRolePanelSelection({ ...settings, mode: 'many' }, '1', undefined, [second])).toEqual({ add: [], remove: [second] });
  expect(buildRolePanelMessage(many, panelId, revision).components[0].components[0]).toMatchObject({
    type: 3, min_values: 0, max_values: 2, custom_id: 'irp:' + panelId + ':' + revision + ':s',
  });
  expect(buildRolePanelMessage(settings, panelId, revision, true).components).toEqual([]);
});

let mf: Miniflare;
let env: Env;
let db: D1Database;
let pair: CryptoKeyPair;
beforeAll(async () => {
  pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair;
  mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'role-panels' } });
  db = await mf.getD1Database('DB') as unknown as D1Database;
  const dir = new NodeURL('../migrations/', import.meta.url);
  for (const name of (await readdir(dir)).filter(name => /^\d+.*\.sql$/.test(name)).sort()) {
    const sql = await readFile(new NodeURL(name, dir), 'utf8');
    for (const statement of sql.replace(/^--.*$/gm, '').split(';').filter(s => s.trim())) await db.prepare(statement).run();
  }
  env = { DB: db, DISCORD_BOT_TOKEN: 'bot-fixture-token', DISCORD_CLIENT_ID: bot,
    DISCORD_PUBLIC_KEY: hex(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer) };
  await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guild, 'Fixture', 'x', 'x').run();
  await db.prepare(`INSERT INTO self_serve_role_panels(guild_id,id,channel_id,message_id,revision,settings_json,enabled)
    VALUES(?,?,?,?,?,?,1)`).bind(guild, panelId, channel, message, revision, JSON.stringify(settings)).run();
});
afterAll(async () => { await mf?.dispose(); });

it('authenticates the exact signed callback, rejects mismatched messages, and preserves externally granted roles', async () => {
  const now = Date.now();
  const joinedAt = new Date(now - 3_600_000).toISOString();
  let memberRoles = [unrelated];
  let audit: unknown[] = [];
  const responseText: string[] = [];
  const writes: { method: string; role: string }[] = [];
  const role = (id: string, position: number, permissions = '0') => ({ id, name: id, permissions, position });
  const fetcher: FetchLike = vi.fn(async (url, init) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '');
    if (path === '/guilds/' + guild) return Response.json({ id: guild, owner_id: owner,
      roles: [role(guild, 0), role(main, 1), role(second, 2), role(unrelated, 3), role(botRole, 5, String((1n << 28n) | 128n))] });
    if (path.endsWith('/channels')) return Response.json([{ id: channel, type: 0, permission_overwrites: [] }]);
    if (path.endsWith('/members/' + bot)) return Response.json({ user: { id: bot }, roles: [botRole] });
    if (path.endsWith('/members/' + member)) return Response.json({ user: { id: member }, roles: memberRoles, joined_at: joinedAt });
    if (path.endsWith('/audit-logs')) return Response.json({ audit_log_entries: audit });
    if (path.endsWith('/messages/@original')) {
      responseText.push(JSON.parse(String(init?.body)).content);
      return new Response(null, { status: 204 });
    }
    if (path.includes('/roles/') && init?.method) {
      const target = path.split('/').at(-1)!;
      writes.push({ method: init.method, role: target });
      if (init.method === 'PUT') {
        memberRoles.push(target);
        audit.unshift({ id: timestampSnowflake(now + 100), action_type: 25, target_id: member, user_id: bot,
          reason: decodeURIComponent(new Headers(init.headers).get('X-Audit-Log-Reason')!),
          changes: [{ key: '$add', new_value: [{ id: target }] }] });
      } else memberRoles = memberRoles.filter(id => id !== target);
      return new Response(null, { status: 204 });
    }
    throw new Error('Unexpected test request');
  });
  let sequence = 0n;
  const callback = async (button: number, options: { id?: string; messageId?: string; valid?: boolean } = {}) => {
    const id = options.id ?? (BigInt(timestampSnowflake(now)) + (++sequence)).toString();
    const body = JSON.stringify({ id, type: 3, application_id: bot, guild_id: guild, channel_id: channel,
      data: { custom_id: 'irp:' + panelId + ':' + revision + ':' + button, component_type: 2 }, token: 'synthetic-token',
      message: { id: options.messageId ?? message, channel_id: channel, author: { id: bot } }, member: { user: { id: member } } });
    const timestamp = String(Math.floor(now / 1000));
    const signature = await crypto.subtle.sign('Ed25519', pair.privateKey, new TextEncoder().encode(timestamp + body));
    const res = await handleDiscordInteraction(new Request('https://example.test/interactions', { method: 'POST', body,
      headers: { 'x-signature-timestamp': timestamp, 'x-signature-ed25519': options.valid === false ? 'f'.repeat(128) : hex(signature) } }),
    env, { fetcher, nowMs: now, context: { waitUntil: work => { queued = work; } } });
    const deferred = queued;
    queued = undefined;
    await deferred;
    return { id, type: (await res.json() as { type?: number }).type, status: res.status };
  };
  let queued: Promise<unknown> | undefined;
  expect(await callback(0, { valid: false })).toMatchObject({ status: 401 });
  expect(await callback(0, { messageId: guild })).toMatchObject({ type: 5 });
  expect(writes).toEqual([]);
  const first = await callback(0);
  expect(first.type).toBe(5);
  expect(writes).toEqual([{ method: 'PUT', role: main }]);
  await callback(0, { id: first.id });
  expect(writes).toHaveLength(1);
  await callback(1);
  expect(writes.slice(1)).toEqual([{ method: 'DELETE', role: main }, { method: 'PUT', role: second }]);
  expect(memberRoles).toEqual([unrelated, second]);

  // A newer moderator grant for the same role voids the earlier panel's ownership.
  audit = [{ id: timestampSnowflake(now + 200), action_type: 25, target_id: member, user_id: owner,
    changes: [{ key: '$add', new_value: [{ id: second }] }] }, ...audit];
  await callback(0);
  expect(responseText.at(-1)).toContain('not verified');
  expect(writes).toHaveLength(3);
  expect(memberRoles).toEqual([unrelated, second]);
});
