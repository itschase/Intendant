import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { sqliteD1 } from './sqlite-d1';
import { deriveCommunityGuildKey, signCommunityEvent, signReceiverDiscovery } from '../shared/community-ingest-auth';
import type { CommunityEvent } from '../shared/community-events';
import { deliverNetworkEventLog, isPrivateNetworkLogChannel } from '../worker/lib/network-event-logging';
import { applyNetworkChange } from '../worker/lib/network-console';
import { handleCommunityIngest } from '../worker/routes/community-ingest';
import { handleReceiverPairing } from '../worker/routes/community-receiver-pairing';
import { handleNetworkEventLogging, parseNetworkLogChange } from '../worker/routes/network-event-logging';
import { authorizeGuildLive } from '../worker/routes/guilds';
import type { Env } from '../worker/types';

const source = '170000000000000001';
const target = '170000000000000002';
const member = '170000000000000003';
const channel = '170000000000000004';
const actor = '170000000000000005';
const instant = 1796947200000;
const hostKey = 'ab'.repeat(32);
const everyoneRole = (guildId: string, permissions = '0') => ({ id: guildId, name: '@everyone', permissions, position: 0, managed: false });
const installCheck = vi.hoisted(() => ({ state: 'ready' }));
const privateChannel = (guildId: string) => ({
  id: channel, guild_id: guildId, name: 'staff-logs', type: 0,
  permission_overwrites: [{ id: guildId, type: 0, allow: '0', deny: '1024' }],
});
const remoteContext = vi.fn();
vi.mock('../worker/lib/discord-api', async (actual) => ({
  ...await actual<typeof import('../worker/lib/discord-api')>(),
  fetchDiscordGuildLiveContext: (...args: unknown[]) => remoteContext(...args),
}));
vi.mock('../worker/lib/server-permission-lock', async actual => ({
  ...await actual<typeof import('../worker/lib/server-permission-lock')>(),
  createServerPermissionCheck: () => async () => installCheck.state,
}));
vi.mock('../worker/routes/auth', () => ({
  resolveAuthenticatedSession: async () => ({ session: { user_id: actor,
    csrf_token_hash: await (await import('../worker/lib/crypto')).sha256Hex('fixture-csrf-token') } }),
}));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: vi.fn() }));

let fixture: ReturnType<typeof sqliteD1>;
let db: D1Database;
let env: Env;
const endpoint = 'https://fixture.example/api/guilds/' + source + '/network/logging';
const updateRequest = (destination = { guildId: target, channelId: channel }, csrf = 'fixture-csrf-token') => new Request(endpoint, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://fixture.example', 'x-csrf-token': csrf },
  body: JSON.stringify({ kind: 'member_join', destination }),
});
const event: CommunityEvent = {
  version: 1, guildId: source, kind: 'member_join', subjectId: member, observedAt: instant,
  sequence: 1, sessionId: 'fixture-gateway', member: { displayName: 'Do not copy', bot: false, pending: false,
    joinedAt: new Date(instant).toISOString(), premiumSince: null, boostKnown: false },
};

beforeAll(async () => {
  fixture = sqliteD1();
  db = fixture.db;
  env = { DB: db, APP_ORIGIN: 'https://fixture.example', DISCORD_BOT_TOKEN: 'test-token-not-real',
    GATEWAY_TOKEN: hostKey, COMMUNITY_GATEWAY_SCOPE: 'installed' } as Env;
  for (const guild of [source, target]) await db.prepare(`INSERT INTO guilds (id, name, installed_at, created_at, updated_at)
    VALUES (?, 'Fixture', '2026-12-10', '2026-12-10', '2026-12-10')`).bind(guild).run();
  await db.prepare(`INSERT INTO server_networks (owner_guild_id, name) VALUES (?, 'Fixture network')`).bind(source).run();
}, 45_000);

beforeEach(async () => {
  await db.batch([
    db.prepare('DELETE FROM network_event_log_settings'),
    db.prepare('DELETE FROM community_event_inbox'),
    db.prepare('DELETE FROM community_event_intake'),
    db.prepare('DELETE FROM server_network_peers'),
    db.prepare("INSERT INTO server_network_peers (owner_guild_id, peer_guild_id, state) VALUES (?, ?, 'active')").bind(source, target),
  ]);
  installCheck.state = 'ready';
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, reason: 'administrator',
    guild: { id: source, name: 'Source', owner: false, permissions: '8', icon: null },
    liveGuilds: [{ id: target, name: 'Target', owner: false, permissions: '8', icon: null }],
  });
  remoteContext.mockReset().mockResolvedValue({ status: 'ok', guild: { id: target, roles: [everyoneRole(target)] }, channels: [privateChannel(target)] });
});
afterAll(() => fixture?.close());

const provider = (guildId: string, privateAccess = true) => vi.fn<typeof fetch>(async (url, init) =>
  init?.method === 'POST' ? Response.json({ id: '170000000000000006' })
    : String(url).endsWith('/roles') ? Response.json([everyoneRole(guildId)])
    : Response.json({ ...privateChannel(guildId), ...(privateAccess ? {} : { permission_overwrites: [] }) }));

it('limits route settings to metadata event categories, valid IDs, and a server administrator', async () => {
  expect(parseNetworkLogChange({ kind: 'message_delete', destination: null })).toBeNull();
  expect(parseNetworkLogChange({ kind: 'member_join', destination: { guildId: 'not-valid', channelId: channel } })).toBeNull();
  expect((await handleNetworkEventLogging(updateRequest(undefined, 'not-valid'), env, source)).status).toBe(403);
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, reason: 'manage_guild',
    guild: { id: source, name: 'Source', owner: false, permissions: '32', icon: null } });
  expect((await handleNetworkEventLogging(updateRequest(), env, source)).status).toBe(403);
  expect(await db.prepare('SELECT COUNT(*) FROM network_event_log_settings').first('COUNT(*)')).toBe(0);
});

it('does not expose channels in a disconnected network and refuses public channels', async () => {
  await db.prepare("UPDATE server_network_peers SET state = 'paused'").run();
  expect((await handleNetworkEventLogging(new Request(endpoint + '?destination=' + target), env, source)).status).toBe(409);
  expect(remoteContext).not.toHaveBeenCalled();
  await db.prepare("UPDATE server_network_peers SET state = 'active'").run();
  remoteContext.mockResolvedValue({ status: 'ok', guild: { id: target },
    channels: [{ ...privateChannel(target), permission_overwrites: [] }] });
  expect((await handleNetworkEventLogging(updateRequest(), env, source)).status).toBe(409);
});

it('shows the source that a route exists while hiding destination IDs after access is revoked', async () => {
  expect((await handleNetworkEventLogging(updateRequest(), env, source)).status).toBe(200);
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, reason: 'administrator',
    guild: { id: source, name: 'Source', owner: false, permissions: '8', icon: null },
    liveGuilds: [{ id: target, name: 'Target', owner: false, permissions: '32', icon: null }],
  });
  const response = await handleNetworkEventLogging(new Request(endpoint), env, source);
  expect(await response.json()).toMatchObject({
    settings: [{ kind: 'member_join', targetGuildId: null, channelId: null, active: 1, coalescedCount: 0 }],
  });
});

it('posts metadata only, suppresses replay and delivery noise, and pauses when destination privacy changes', async () => {
  expect((await handleNetworkEventLogging(updateRequest(), env, source)).status).toBe(200);
  const discord = provider(target);
  await deliverNetworkEventLog(env, { ...event, replayed: true }, instant, discord);
  await deliverNetworkEventLog(env, { ...event, observedAt: instant - 180_000 }, instant, discord);
  expect(discord).not.toHaveBeenCalled();
  await deliverNetworkEventLog(env, event, instant, discord);
  const body = JSON.parse(String(discord.mock.calls[2][1]?.body));
  expect(body).toMatchObject({ content: expect.stringContaining('Member ID: `' + member), allowed_mentions: { parse: [], roles: [] } });
  expect(body.content).not.toContain('Do not copy');
  await deliverNetworkEventLog(env, { ...event, observedAt: instant + 1 }, instant + 1, discord);
  expect(discord).toHaveBeenCalledTimes(3);
  expect(await db.prepare('SELECT coalesced_count FROM network_event_log_settings').first('coalesced_count')).toBe(1);
  const publicChannel = provider(target, false);
  await deliverNetworkEventLog(env, { ...event, observedAt: instant + 16_000 }, instant + 16_000, publicChannel);
  expect(publicChannel).toHaveBeenCalledTimes(1);
  expect(await db.prepare('SELECT last_outcome FROM network_event_log_settings').first('last_outcome')).toBe('blocked');
});

it('keeps paused or disconnected links from sending any traffic', async () => {
  expect((await handleNetworkEventLogging(updateRequest(), env, source)).status).toBe(200);
  const discord = provider(target);
  await db.prepare("UPDATE server_network_peers SET state = 'paused'").run();
  await deliverNetworkEventLog(env, event, instant, discord);
  expect(discord).not.toHaveBeenCalled();
  await db.prepare('DELETE FROM server_network_peers').run();
  expect(await db.prepare('SELECT COUNT(*) FROM network_event_log_settings').first('COUNT(*)')).toBe(0);
  await deliverNetworkEventLog(env, event, instant, discord);
  expect(discord).not.toHaveBeenCalled();
});

it('requires fresh route consent even after a connection is deliberately restored', async () => {
  expect((await handleNetworkEventLogging(updateRequest(), env, source)).status).toBe(200);
  const paused = await applyNetworkChange(db, source, 'Source', { action: 'pause', direction: 'outbound', otherGuildId: target });
  expect(paused).toBe(true);
  expect(await applyNetworkChange(db, source, 'Source', { action: 'resume', direction: 'outbound', otherGuildId: target })).toBe(true);
  expect(await applyNetworkChange(db, target, 'Target', { action: 'connect', peerGuildId: source }, { verifiedPairAdministrator: true })).toBe(true);
  const fetcher = provider(target);
  await deliverNetworkEventLog(env, event, instant, fetcher);
  expect(fetcher).not.toHaveBeenCalled();
  // The previous Worker also checks this deadline before claiming a send.
  expect(await db.prepare('SELECT next_attempt_at FROM network_event_log_settings').first('next_attempt_at')).toBe(Number.MAX_SAFE_INTEGER);
  const settings = await (await handleNetworkEventLogging(new Request(endpoint), env, source)).json();
  expect(settings).toMatchObject({ settings: [{ targetGuildId: target, channelId: channel, active: 0, linkSuspended: 1 }] });
  expect(await (await handleNetworkEventLogging(updateRequest(), env, source)).json()).toMatchObject({
    settings: [{ targetGuildId: target, channelId: channel, active: 1, linkSuspended: 0 }],
  });
  await deliverNetworkEventLog(env, event, instant + 1, fetcher);
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
});

it('enrolls an installed logging-only server and delivers one post from signed duplicate frames', async () => {
  remoteContext.mockResolvedValue({ status: 'ok', guild: { id: source, roles: [everyoneRole(source)] }, channels: [privateChannel(source)] });
  expect((await handleNetworkEventLogging(updateRequest({ guildId: source, channelId: channel }), env, source)).status).toBe(200);
  const directory = await handleReceiverPairing(new Request('https://fixture.example/api/internal/community/receiver', {
    method: 'POST', headers: await signReceiverDiscovery(hostKey, instant),
  }), env, instant);
  expect(await directory.json()).toEqual({ version: 1, guildIds: [source] });

  const discord = provider(source);
  const key = await deriveCommunityGuildKey(hostKey, source);
  const queue: Promise<unknown>[] = [];
  for (let i = 0; i < 2; i++) {
    const receivedAt = instant + i * 16_000; // Beyond the noise limit; only inbox dedupe can suppress the duplicate.
    const signed = await signCommunityEvent(event, key, receivedAt);
    const response = await handleCommunityIngest(new Request('https://fixture.example/api/internal/community/events', { method: 'POST', ...signed }),
      env, receivedAt, { fetcher: discord, waitUntil: p => queue.push(p) });
    expect(response.status).toBe(204);
    await Promise.all(queue);
  }
  expect(discord.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  expect(await db.prepare('SELECT member_json FROM community_event_inbox WHERE guild_id = ?').bind(source).first()).toEqual({ member_json: null });
});

it('rejects ordinary and individual channels grants, while accepting verified staff grants', () => {
  const staffId = '170000000000000099';
  const role = { id: staffId, name: 'Staff', permissions: '8192', position: 1, managed: false };
  const candidate = { ...privateChannel(target), permission_overwrites: [
    { id: target, type: 0 as const, allow: '0', deny: '1024' },
    { id: staffId, type: 0 as const, allow: '1024', deny: '0' },
  ] };
  expect(isPrivateNetworkLogChannel(candidate, target, [everyoneRole(target), role])).toBe(true);
  expect(isPrivateNetworkLogChannel(candidate, target, [])).toBe(false);
  expect(isPrivateNetworkLogChannel(candidate, target, [everyoneRole(target, '8'), role])).toBe(false);
  expect(isPrivateNetworkLogChannel(candidate, target, [everyoneRole(target), { ...role, permissions: '1024' }])).toBe(false);
  expect(isPrivateNetworkLogChannel({ ...candidate, permission_overwrites: [
    candidate.permission_overwrites[0], { id: actor, type: 1, allow: '1024', deny: '0' },
  ] }, target, [everyoneRole(target), role])).toBe(false);
});

it('fails closed when a destination role no longer carries a staff permission', async () => {
  expect((await handleNetworkEventLogging(updateRequest(), env, source)).status).toBe(200);
  const roleId = '170000000000000099';
  const discord = vi.fn<typeof fetch>(async (url) => String(url).endsWith('/roles')
    ? Response.json([everyoneRole(target), { id: roleId, permissions: '1024' }])
    : Response.json({ ...privateChannel(target), permission_overwrites: [
      ...privateChannel(target).permission_overwrites, { id: roleId, type: 0, allow: '1024', deny: '0' },
    ] }));
  await deliverNetworkEventLog(env, event, instant, discord);
  expect(discord).toHaveBeenCalledTimes(2);
  expect(discord.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  expect(await db.prepare('SELECT last_outcome FROM network_event_log_settings').first('last_outcome')).toBe('blocked');
});

it('honors Discord retry-after without replaying the event', async () => {
  expect((await handleNetworkEventLogging(updateRequest(), env, source)).status).toBe(200);
  const fetcher = provider(target);
  fetcher.mockResolvedValueOnce(Response.json({ retry_after: 90 }, { status: 429 }));
  await deliverNetworkEventLog(env, event, instant, fetcher);
  await deliverNetworkEventLog(env, { ...event, observedAt: instant + 20_000 }, instant + 20_000, fetcher);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await db.prepare('SELECT last_outcome, next_attempt_at FROM network_event_log_settings').first())
    .toEqual({ last_outcome: 'rate_limited', next_attempt_at: instant + 90_000 });
});
