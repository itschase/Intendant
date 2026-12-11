import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { sqliteD1 } from './sqlite-d1';
import { buildRolePanelMessage, parseRolePanelSettings, planRolePanelSelection, type RolePanelSettings } from '../shared/role-panels';
import type { FetchLike } from '../worker/lib/discord-api';
import { handleDiscordInteraction } from '../worker/routes/interactions';
import { handleRolePanels } from '../worker/routes/role-panels';
import { sha256Hex } from '../worker/lib/crypto';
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
const adminHarness = vi.hoisted(() => ({ actor: '', hash: '', owner: true }));
vi.mock('../worker/routes/auth', async importOriginal => ({
  ...await importOriginal<typeof import('../worker/routes/auth')>(),
  resolveAuthenticatedSession: async () => ({ session: { user_id: adminHarness.actor, csrf_token_hash: adminHarness.hash } }),
}));
vi.mock('../worker/routes/guilds', async importOriginal => ({
  ...await importOriginal<typeof import('../worker/routes/guilds')>(),
  authorizeGuildLive: async () => ({ ok: true, guild: { owner: adminHarness.owner, name: 'Fixture' } }),
}));

it('bounds component IDs, allows an empty dropdown choice, and rejects duplicates and invalid inputs', () => {
  const many = { ...settings, layout: 'select', mode: 'many', purpose: 'fan-subscriptions' } as const;
  expect(parseRolePanelSettings({ ...many, mode: 'one' })).toBeNull();
  expect(parseRolePanelSettings({ ...many, purpose: 'other' })).toBeNull();
  expect(parseRolePanelSettings(many)).toEqual(many);
  expect(parseRolePanelSettings({ ...settings, options: [settings.options[0], settings.options[0]] })).toBeNull();
  expect(parseRolePanelSettings({ ...settings, prerequisiteRoleId: main })).toBeNull();
  expect(parseRolePanelSettings({ ...settings, options: [{ ...settings.options[0], prerequisiteRoleId: second }, settings.options[1]] })).toBeNull();
  const gated = { ...settings, options: [{ ...settings.options[0], prerequisiteRoleId: unrelated, buttonStyle: 'success' as const }, settings.options[1]] };
  expect(parseRolePanelSettings({ ...settings, options: [{ ...settings.options[0], buttonStyle: 'link' }] })).toBeNull();
  expect(parseRolePanelSettings(gated)).toEqual(gated);
  expect(buildRolePanelMessage(gated, panelId, revision).components[0].components[0]).toMatchObject({
    custom_id: 'irp2:' + panelId + ':' + revision + ':0', style: 3,
  });
  expect(planRolePanelSelection({ ...settings, prerequisiteRoleId: unrelated }, '0', undefined, [])).toBeNull();
  expect(planRolePanelSelection(many, 's', [unrelated], [])).toBeNull();
  expect(planRolePanelSelection(many, 's', [], [main, unrelated])).toEqual({ add: [], remove: [main] });
  expect(planRolePanelSelection({ ...settings, mode: 'many' }, '1', undefined, [second])).toEqual({ add: [], remove: [second] });
  expect(buildRolePanelMessage(many, panelId, revision).components[0].components[0]).toMatchObject({
    type: 3, min_values: 0, max_values: 2, placeholder: 'Choose alerts to follow', custom_id: 'irp:' + panelId + ':' + revision + ':s',
  });
  expect(buildRolePanelMessage(settings, panelId, revision, true).components).toEqual([]);
  const limited = { ...many, maxSelections: 1, allowDeselect: false };
  expect(parseRolePanelSettings(limited)).toEqual(limited);
  expect(parseRolePanelSettings({ ...many, maxSelections: -1 })).toBeNull();
  expect(buildRolePanelMessage(limited, panelId, revision).components[0].components[0]).toMatchObject({
    min_values: 1, max_values: 1, custom_id: 'irp3:' + panelId + ':' + revision + ':s',
  });
  expect(planRolePanelSelection(limited, 's', [], [main])).toEqual({ add: [], remove: [] });
});

let fixture: ReturnType<typeof sqliteD1>;
let env: Env;
let db: D1Database;
let pair: CryptoKeyPair;
beforeAll(async () => {
  pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair;
  fixture = sqliteD1();
  db = fixture.db;
  env = { DB: db, DISCORD_BOT_TOKEN: 'bot-fixture-token', DISCORD_CLIENT_ID: bot,
    DISCORD_PUBLIC_KEY: hex(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer) };
  await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guild, 'Fixture', 'x', 'x').run();
  await db.prepare(`INSERT INTO self_serve_role_panels(guild_id,id,channel_id,message_id,revision,settings_json,enabled)
    VALUES(?,?,?,?,?,?,1)`).bind(guild, panelId, channel, message, revision, JSON.stringify(settings)).run();
});
afterAll(() => fixture?.close());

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
  const callback = async (button: number | 's', options: {
    id?: string; panel?: string; values?: string[]; messageId?: string; valid?: boolean; gated?: boolean; limited?: boolean;
  } = {}) => {
    const id = options.id ?? (BigInt(timestampSnowflake(now)) + (++sequence)).toString();
    const body = JSON.stringify({ id, type: 3, application_id: bot, guild_id: guild, channel_id: channel,
      data: { custom_id: (options.limited ? 'irp3:' : options.gated ? 'irp2:' : 'irp:') + (options.panel ?? panelId) + ':' + revision + ':' + button,
        component_type: button === 's' ? 3 : 2, ...(button === 's' && { values: options.values }) }, token: 'synthetic-token',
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

  const fanId = 'c'.repeat(32);
  const fanSettings = { ...settings, mode: 'many', layout: 'select', purpose: 'fan-subscriptions' };
  await db.prepare('INSERT INTO self_serve_role_panels(guild_id,id,channel_id,message_id,revision,settings_json,enabled) VALUES (?,?,?,?,?,?,1)')
    .bind(guild, fanId, channel, message, revision, JSON.stringify(fanSettings)).run();
  await callback('s', { panel: fanId, values: [main, second] });
  expect(memberRoles).toEqual([unrelated, second, main]);
  await callback('s', { panel: fanId, values: [] });
  expect(memberRoles).toEqual([unrelated, second]);
  expect(writes.slice(3)).toEqual([{ method: 'PUT', role: main }, { method: 'DELETE', role: main }]);
  expect(responseText.at(-1)).toContain('not verified');

  const gatedId = 'd'.repeat(32);
  const gated = { ...fanSettings, options: [settings.options[0], { ...settings.options[1], prerequisiteRoleId: unrelated }] };
  await db.prepare('INSERT INTO self_serve_role_panels(guild_id,id,channel_id,message_id,revision,settings_json,enabled) VALUES (?,?,?,?,?,?,1)')
    .bind(guild, gatedId, channel, message, revision, JSON.stringify(gated)).run();
  memberRoles = [];
  await callback('s', { panel: gatedId, values: [main, second] });
  expect(responseText.at(-1)).toContain('no longer active');
  await callback('s', { panel: gatedId, gated: true, values: [main, second] });
  expect(responseText.at(-1)).toContain('required role');
  expect(writes).toHaveLength(5);
  memberRoles = [unrelated];
  await callback('s', { panel: gatedId, gated: true, values: [second] });
  expect(memberRoles).toEqual([unrelated, second]);
  memberRoles = [second];
  await callback('s', { panel: gatedId, gated: true, values: [] });
  expect(memberRoles).toEqual([]);

  const limitedId = 'e'.repeat(32);
  const limited = { ...fanSettings, maxSelections: 1, allowDeselect: false };
  await db.prepare('INSERT INTO self_serve_role_panels(guild_id,id,channel_id,message_id,revision,settings_json,enabled) VALUES (?,?,?,?,?,?,1)')
    .bind(guild, limitedId, channel, message, revision, JSON.stringify(limited)).run();
  await callback('s', { panel: limitedId, values: [main] });
  expect(memberRoles).toEqual([]);
  await callback('s', { panel: limitedId, limited: true, values: [main] });
  expect(memberRoles).toEqual([main]);
  const limitedWrites = writes.length;
  await callback('s', { panel: limitedId, limited: true, values: [second] });
  expect(responseText.at(-1)).toContain('role limit');
  await callback('s', { panel: limitedId, limited: true, values: [] });
  expect(memberRoles).toEqual([main]);
  expect(writes).toHaveLength(limitedWrites);
});

it('requires owner and CSRF, posts once, updates the original, and disables even if Discord is unavailable', async () => {
  const csrf = 'synthetic-csrf-token';
  adminHarness.actor = owner;
  adminHarness.hash = await sha256Hex(csrf);
  const publishedMessage = '190000000000000034';
  let unavailable = false;
  let discordMessage: Record<string, unknown> | undefined;
  const effects: string[] = [];
  const collection = `/channels/${channel}/messages`;
  const fetcher: FetchLike = vi.fn(async (url, init) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '');
    if (path === '/guilds/' + guild) return Response.json({ id: guild, owner_id: owner, roles: [
      { id: guild, name: '@everyone', permissions: '0', position: 0 },
      { id: main, name: 'Main', permissions: '0', position: 1 },
      { id: second, name: 'Second', permissions: '0', position: 2 },
      { id: botRole, name: 'Intendant', permissions: '8', position: 5 },
    ] });
    if (path.endsWith('/channels')) return Response.json([{ id: channel, type: 0, permission_overwrites: [] }]);
    if (path.endsWith('/members/' + bot)) return Response.json({ user: { id: bot }, roles: [botRole] });
    if (path.startsWith(collection)) {
      if (unavailable) return new Response(null, { status: 503 });
      if (init?.method === 'POST' || init?.method === 'PATCH') {
        effects.push(init.method + ' ' + path);
        discordMessage = { id: publishedMessage, author: { id: bot }, channel_id: channel, ...JSON.parse(String(init.body)) };
      }
      if (discordMessage) return Response.json(discordMessage);
    }
    return new Response(null, { status: 404 });
  });
  const run = (payload?: Record<string, unknown>, token = csrf) => handleRolePanels(new Request(
    `https://example.test/api/guilds/${guild}/community/role-panels`, !payload ? undefined : {
      method: 'POST', headers: { origin: 'https://example.test', 'x-csrf-token': token }, body: JSON.stringify(payload),
    }), env, guild, fetcher);
  const fan = { ...settings, mode: 'many', purpose: 'fan-subscriptions' };
  const save = { action: 'save', settings: fan };
  adminHarness.owner = false;
  expect((await run(save)).status).toBe(403);
  adminHarness.owner = true;
  expect((await run(save, 'wrong')).status).toBe(403);
  expect((await run({ action: 'publish', settings })).status).toBe(409);
  const draft = await (await run(save)).json() as { panel: { id: string; revision: string; messageId: null } };
  expect(draft.panel.messageId).toBeNull();
  expect(effects).toEqual([]);
  expect((await run({ action: 'publish', id: draft.panel.id, revision: draft.panel.revision, settings })).status).toBe(400);
  const restricted = { ...fan, options: [fan.options[0], { ...fan.options[1], prerequisiteRoleId: botRole }] };
  const request = { action: 'publish', id: draft.panel.id, revision: draft.panel.revision, settings: restricted };
  expect((await run({ ...request, settings: { ...restricted, options: [{ ...fan.options[0], prerequisiteRoleId: unrelated }] } })).status).toBe(400);
  const posted = await (await run(request)).json() as { panel: { id: string; revision: string; enabled: boolean; messageId: string } };
  expect(posted.panel).toMatchObject({ enabled: true, messageId: publishedMessage });
  expect((await run(request)).status).toBe(409);
  const edited = await (await run({ ...request, revision: posted.panel.revision, settings: { ...restricted, title: 'New title' } }))
    .json() as { panel: { id: string; revision: string; enabled: boolean; messageId: string } };
  expect(edited.panel).toMatchObject({ enabled: true, messageId: publishedMessage });
  expect(effects).toEqual(['POST ' + collection, 'PATCH ' + collection + '/' + publishedMessage]);
  unavailable = true;
  expect(await (await run({ action: 'disable', id: edited.panel.id, revision: edited.panel.revision })).json())
    .toMatchObject({ panel: { enabled: false, messageId: publishedMessage }, controlsRemoved: false });
  expect(await (await run()).json()).toMatchObject({ inventory: { channels: [{ id: channel }], roles: [{ id: main }, { id: second }] } });
});
