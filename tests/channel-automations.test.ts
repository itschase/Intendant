import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deriveCommunityGuildKey, signCommunityEvent } from '../shared/community-ingest-auth';
import { createChannelAutomationForwarder, type ChannelAutomationEvent } from '../shared/sticky-message-events';
import { runChannelAutomation } from '../worker/lib/channel-automations';
import { handleChannelAutomations } from '../worker/routes/channel-automations';
import { handleCommunityIngest } from '../worker/routes/community-ingest';
import { authorizeGuildLive } from '../worker/routes/guilds';
import type { Env } from '../worker/types';
import { sqliteD1 } from './sqlite-d1';

const guild = '170000000000000001';
const channel = '170000000000000002';
const other = '170000000000000003';
const actor = '170000000000000004';
const emoji = '170000000000000005';
const now = 1796947200000;
const token = 'ab'.repeat(32);
const origin = 'https://fixture.example';
const route = origin + '/api/guilds/' + guild + '/channel-automations';

vi.mock('../worker/routes/auth', () => ({
  resolveAuthenticatedSession: async () => ({ session: { user_id: actor,
    csrf_token_hash: await (await import('../worker/lib/crypto')).sha256Hex('fixture-csrf-token') } }),
}));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: vi.fn() }));
vi.mock('../worker/lib/server-permission-lock', async actual => ({
  ...await actual<typeof import('../worker/lib/server-permission-lock')>(),
  createServerPermissionCheck: () => async () => 'ready',
}));

let fixture: ReturnType<typeof sqliteD1>;
let env: Env;

beforeEach(() => {
  fixture = sqliteD1();
  env = { DB: fixture.db, APP_ORIGIN: origin, COMMUNITY_INGEST_ROOT: token,
    DISCORD_BOT_TOKEN: 'fixture-token', COMMUNITY_CHANNEL_AUTOMATION_CHANNELS: guild + ':' + channel } as Env;
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, reason: 'administrator',
    guild: { id: guild, name: 'Fixture', owner: false, permissions: '8', icon: null } });
});
afterEach(() => fixture.close());

function event(at: number, channelId = channel): ChannelAutomationEvent {
  return { version: 1, type: 'channel_automation_activity', guildId: guild, channelId,
    observedAt: at, messageId: String(BigInt(at - 1420070400000) << 22n) };
}

const change = (overrides: object = {}) => new Request(route, {
  method: 'POST', headers: { Origin: origin, 'x-csrf-token': 'fixture-csrf-token' },
  body: JSON.stringify({ channelId: channel, revision: 0, reaction: '🎉', threadName: 'Discussion', enabled: true, ...overrides }),
});

function discord(reaction = new Response(null, { status: 204 }), thread = Response.json({ code: 160004 }, { status: 400 })) {
  return vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method === 'PUT') return reaction.clone();
    if (init?.method === 'POST') return thread.clone();
    if (String(url).endsWith('/emojis/' + emoji)) return Response.json({ id: emoji, name: 'party', roles: [], available: true });
    return Response.json({ id: channel, guild_id: guild, type: 0 });
  });
}

async function save(fetcher: ReturnType<typeof discord>, overrides?: object) {
  const response = await handleChannelAutomations(change(overrides), env, guild, fetcher, now - 500);
  expect(response.status).toBe(200);
  expect(fetcher.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
  fetcher.mockClear();
}

async function ingest(activity: ChannelAutomationEvent, fetcher: ReturnType<typeof discord>, key?: ArrayBuffer) {
  const signed = await signCommunityEvent(activity, key ?? await deriveCommunityGuildKey(token, guild), activity.observedAt);
  return handleCommunityIngest(new Request(origin + '/api/internal/community/events', { method: 'POST', ...signed }),
    env, activity.observedAt, { fetcher });
}

const statuses = () => fixture.sqlite.prepare('SELECT action,status FROM channel_automation_receipts ORDER BY action').all();

it('verifies configuration without posting, rejects foreign channels and stale revisions, and reloads settings', async () => {
  const fetcher = discord();
  expect((await handleChannelAutomations(change({ channelId: other }), env, guild, fetcher)).status).toBe(409);
  expect(fetcher).not.toHaveBeenCalled();
  expect((await handleChannelAutomations(change({ reaction: 'words' }), env, guild, fetcher)).status).toBe(400);
  await save(fetcher, { reaction: '<:party:' + emoji + '>' });
  expect((await handleChannelAutomations(change(), env, guild, fetcher)).status).toBe(409);
  const reload = await handleChannelAutomations(new Request(route), env, guild, fetcher, now);
  expect(await reload.json()).toMatchObject({
    scopedChannelIds: [channel], settings: [{ channelId: channel, enabled: true, threadName: 'Discussion', revision: 1 }], recent: [],
  });
  vi.mocked(authorizeGuildLive).mockResolvedValueOnce({ ok: true, reason: 'manage_guild',
    guild: { id: guild, name: 'Fixture', owner: false, permissions: '32', icon: null } });
  expect((await handleChannelAutomations(new Request(route), env, guild, fetcher)).status).toBe(403);
});

it('handles two independent Discord outcomes under concurrent signed duplicate delivery and after a restart', async () => {
  const fetcher = discord();
  await save(fetcher);
  const activity = event(now);
  expect((await ingest(activity, fetcher, new Uint8Array(32).buffer)).status).toBe(401);
  expect((await ingest(event(now, other), fetcher)).status).toBe(204);
  expect(fetcher).not.toHaveBeenCalled();
  expect((await Promise.all([ingest(activity, fetcher), ingest(activity, fetcher)])).map(r => r.status)).toEqual([204, 204]);
  expect(fetcher.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET', 'PUT', 'POST']);
  expect(fetcher.mock.calls[1][0]).toBe('https://discord.com/api/v10/channels/' + channel + '/messages/' + activity.messageId + '/reactions/%F0%9F%8E%89/@me');
  expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toEqual({ name: 'Discussion' });
  expect(statuses()).toEqual([{ action: 'reaction', status: 'applied' }, { action: 'thread', status: 'already_exists' }]);

  const reopened = { ...env };
  await runChannelAutomation(reopened, { ...activity, observedAt: now + 31_000 }, now + 31_000, fetcher, async () => true);
  await runChannelAutomation(reopened, { ...activity, observedAt: now + 61_000 }, now + 61_000, fetcher, async () => true);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('blocks both actions after permission drift and detects a settings change before sending', async () => {
  const fetcher = discord();
  await save(fetcher);
  await runChannelAutomation(env, event(now), now, fetcher, async () => false);
  expect(statuses()).toEqual([{ action: 'reaction', status: 'blocked' }, { action: 'thread', status: 'blocked' }]);
  await runChannelAutomation(env, event(now + 31_000), now + 31_000, fetcher, async () => {
    const paused = await handleChannelAutomations(change({ revision: 1, enabled: false }), env, guild, fetcher, now + 31_000);
    expect(paused.status).toBe(200);
    return true;
  });
  expect(fetcher.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
  expect(statuses().filter(row => row.status === 'changed')).toHaveLength(2);
});

it('records a removed custom emoji and an independent thread, and honors Discord cooldowns for new posts', async () => {
  const threadEvent = event(now);
  const fetcher = discord(Response.json({ code: 10014 }, { status: 400 }),
    Response.json({ id: threadEvent.messageId, parent_id: channel, guild_id: guild, type: 11 }));
  await save(fetcher, { reaction: '<:party:' + emoji + '>' });
  await ingest(threadEvent, fetcher);
  expect(statuses()).toEqual([{ action: 'reaction', status: 'emoji_unavailable' }, { action: 'thread', status: 'applied' }]);
  const limited = discord(Response.json({ retry_after: 90 }, { status: 429, headers: { 'X-RateLimit-Global': 'true' } }));
  await ingest(event(now + 31_000), limited);
  expect(limited.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET', 'PUT']);
  await ingest(event(now + 65_000), limited);
  expect(limited).toHaveBeenCalledTimes(2);
  expect(statuses().filter(row => row.status === 'rate_limited')).toHaveLength(2);
});

it('projects only opted-in ordinary human posts and never signs author or content', async () => {
  const sample = event(now);
  const deliver = vi.fn(async () => {});
  const forward = createChannelAutomationForwarder(new Set([guild + ':' + channel]), deliver, new AbortController().signal);
  const packet = { guild_id: guild, channel_id: channel, id: sample.messageId, type: 0, author: { id: actor }, content: 'private text' };
  forward({ ...packet, author: { id: actor, bot: true } }, now);
  forward({ ...packet, webhook_id: actor }, now);
  forward({ ...packet, channel_id: other }, now);
  forward(packet, now);
  forward(packet, now + 1000);
  await Promise.resolve();
  expect(deliver).toHaveBeenCalledExactlyOnceWith(sample, expect.any(AbortSignal));
});

it('records each reaction separately, isolates thread success, and keeps advanced rules dormant for older Workers', async () => {
  const activity = event(now);
  const fetcher = discord(new Response(null, { status: 204 }), Response.json({
    id: activity.messageId, parent_id: channel, guild_id: guild, type: 11,
  }));
  expect((await handleChannelAutomations(change({ reaction: '🎉 🎉' }), env, guild, fetcher)).status).toBe(400);
  expect((await handleChannelAutomations(change({ reaction: '🎉 👍', cooldownSeconds: 30 }), env, guild, fetcher)).status).toBe(400);
  expect((await handleChannelAutomations(change({ reaction: '🎉 👍 ❤️ 🔥 👀 🤝' }), env, guild, fetcher)).status).toBe(400);
  await save(fetcher, { reaction: '🎉 👍 ❤️ 🔥 👀', cooldownSeconds: 360 });
  expect(fixture.sqlite.prepare('SELECT enabled, advanced_enabled FROM channel_automation_settings').get())
    .toEqual({ enabled: 0, advanced_enabled: 1 });
  fetcher.mockImplementationOnce(async () => Response.json({ id: channel, guild_id: guild, type: 0 }));
  fetcher.mockImplementationOnce(async () => new Response(null, { status: 204 }));
  fetcher.mockImplementationOnce(async () => Response.json({ code: 10014 }, { status: 400 }));
  await ingest(activity, fetcher);
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(5);
  expect(fixture.sqlite.prepare('SELECT emoji,status FROM channel_automation_extra_reactions').all()).toEqual(expect.arrayContaining([
    { emoji: '👍', status: 'emoji_unavailable' }, { emoji: '❤️', status: 'applied' },
  ]));
  expect(statuses()).toEqual([{ action: 'reaction', status: 'applied' }, { action: 'thread', status: 'applied' }]);
  await ingest(event(now + 359_000), fetcher);
  expect(fetcher).toHaveBeenCalledTimes(7);
  const workspace = await (await handleChannelAutomations(new Request(route), env, guild, fetcher, now)).json();
  expect(workspace).toMatchObject({ settings: [{ reaction: '🎉 👍 ❤️ 🔥 👀', cooldownSeconds: 360, enabled: true }],
    recent: expect.arrayContaining([{ channelId: channel, messageId: activity.messageId, status: 'emoji_unavailable',
      action: 'reaction', emoji: '👍', attemptedAt: now }]) });
});
