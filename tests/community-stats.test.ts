// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CommunityEvent } from '../shared/community-events';
import { collectMembershipStats, pruneMembershipStats, purgeMembershipStats,
  readMembershipStats, setMembershipStatsEnabled } from '../worker/lib/community-stats';
import { ingestActivityMinute, readActivityStats, setActivityStatsEnabled, setStatsExclusions } from '../worker/lib/stats-activity';
import { statsMessageChannel, statsMinuteEnvelope, summarizeMessageMinute, summarizeVoiceMinute } from '../shared/stats-observation';
import { applyStatsCounter, previewStatsCounter } from '../worker/lib/stats-counter';
import { deriveCommunityGuildKey, signCommunityEvent } from '../shared/community-ingest-auth';
import { handleCommunityIngest } from '../worker/routes/community-ingest';
import type { FetchLike } from '../worker/lib/discord-api';
import type { Env } from '../worker/types';
import { handleCommunityStats } from '../worker/routes/community-stats';
import { sha256Hex } from '../worker/lib/crypto';
import { resolveAuthenticatedSession } from '../worker/routes/auth';
import { authorizeGuildLive } from '../worker/routes/guilds';

vi.mock('../worker/routes/auth', () => ({ resolveAuthenticatedSession: vi.fn() }));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: vi.fn() }));

const guildId = '100000000000000001';
const secondGuild = '100000000000000002';
const memberId = '200000000000000001';
const hour = 3_600_000;
const today = Date.UTC(2026, 0, 1);

function membership(guild: string, observedAt: number, kind: 'member_join' | 'member_leave', sequence: number): CommunityEvent {
  return {
    version: 1, guildId: guild, subjectId: memberId, kind, observedAt, sessionId: 'gateway-test', sequence,
    member: kind === 'member_join' ? {
      bot: false, pending: false, joinedAt: new Date(observedAt).toISOString(), premiumSince: null, boostKnown: false,
    } : null,
  };
}

describe('opt-in community membership stats', () => {
  let mf: Miniflare;
  let db: D1Database;
  beforeAll(async () => {
    mf = new Miniflare({
      modules: true, script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'community-stats-test' },
    });
    db = (await mf.getD1Database('DB')) as unknown as D1Database;
    for (const name of ['0001_initial.sql', '0006_community_event_inbox.sql', '0007_announcement_delivery.sql', '0009_community_stats.sql', '0013_multiple_statistics_channels.sql']) {
      const sql = await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
      for (const statement of sql.replace(/^--.*$/gm, '').split(';').filter((part) => part.trim())) {
        await db.prepare(statement).run();
      }
    }
    for (const id of [guildId, secondGuild]) {
      await db.prepare('INSERT INTO guilds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .bind(id, 'Synthetic guild', new Date(today).toISOString(), new Date(today).toISOString()).run();
    }
  });

  afterAll(async () => { await mf?.dispose(); });

  it('counts only opted-in, observed activity and deduplicates parallel joins across sessions', async () => {
    const join = membership(guildId, today + 1, 'member_join', 1);
    const leave = membership(guildId, today + 2 * hour + 1, 'member_leave', 2);
    expect(await collectMembershipStats(db, join, today + 1)).toBe(false);
    await setMembershipStatsEnabled(db, guildId, true, today + 1);
    expect(await collectMembershipStats(db, membership(guildId, today, 'member_join', 9), today + 1)).toBe(false);
    const results = await Promise.all([collectMembershipStats(db, join, today + 1),
      collectMembershipStats(db, { ...join, sessionId: 'resumed', sequence: 99 }, today + 1)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await collectMembershipStats(db, { ...leave, guildId: secondGuild }, today + 3 * hour)).toBe(false);
    expect(await collectMembershipStats(db, leave, today + 3 * hour)).toBe(true);
    expect(await readMembershipStats(db, guildId, today, today + 3 * hour, today + 3 * hour)).toEqual({
      collectingSince: today + 1,
      buckets: [{ bucket_start: today, joins: 1, leaves: 0 }, { bucket_start: today + 2 * hour, joins: 0, leaves: 1 }],
    });
    const receipts = await db.prepare('SELECT event_digest FROM community_stats_receipts').all();
    expect(JSON.stringify(receipts.results)).not.toContain(memberId);
  });

  it('pauses without losing history, rejects expired replay and purges one tenant only', async () => {
    const join = membership(secondGuild, today + 1, 'member_join', 1);
    await setMembershipStatsEnabled(db, secondGuild, true, today);
    expect(await collectMembershipStats(db, join, today + 1)).toBe(true);
    await setMembershipStatsEnabled(db, secondGuild, false, today + 2);
    expect(await collectMembershipStats(db, membership(secondGuild, today + 3, 'member_leave', 2), today + 3)).toBe(false);
    expect(await readMembershipStats(db, secondGuild, today, today + hour, today + hour)).toEqual({
      collectingSince: null, buckets: [{ bucket_start: today, joins: 1, leaves: 0 }],
    });
    await pruneMembershipStats(db, secondGuild, today + 8 * 24 * hour);
    await setMembershipStatsEnabled(db, secondGuild, true, today + 8 * 24 * hour);
    expect(await collectMembershipStats(db, join, today + 8 * 24 * hour)).toBe(false);
    await purgeMembershipStats(db, secondGuild);
    expect(await readMembershipStats(db, secondGuild, today, today + hour, today + hour)).toEqual({
      collectingSince: null, buckets: [],
    });
    expect((await readMembershipStats(db, guildId, today, today + hour, today + hour)).buckets)
      .toEqual([{ bucket_start: today, joins: 1, leaves: 0 }]);
  });

  it('deduplicates aggregate updates and distinguishes observed zeros from gaps', async () => {
    const excluded = '300000000000000001';
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(guildId).run();
    await setActivityStatsEnabled(db, guildId, 'messages', true, today);
    await setStatsExclusions(db, guildId, [excluded], today);
    const minute = { guildId, kind: 'messages' as const, minute: today, channels: [
      { channelId: excluded, total: 42 }, { channelId: '300000000000000002', total: 3 },
    ] };
    const now = today + 2 * hour;
    await expect(Promise.all([ingestActivityMinute(db, minute, now), ingestActivityMinute(db, minute, now)]))
      .resolves.toEqual(expect.arrayContaining([true, false]));
    expect(await ingestActivityMinute(db, { ...minute, guildId: secondGuild }, now)).toBe(false);
    expect(await ingestActivityMinute(db, { ...minute, minute: today + 59 * 60_000, channels: [] }, now)).toBe(true);
    expect(await ingestActivityMinute(db, { ...minute, minute: today + hour, channels: [] }, now)).toBe(true);
    expect((await readActivityStats(db, guildId, today, now, now)).messages).toEqual([
      { bucket_start: today, covered_minutes: 2, total: 3 },
      { bucket_start: today + hour, covered_minutes: 1, total: 0 },
    ]);
    expect(await ingestActivityMinute(db, { ...minute, minute: now, channels: [] }, now)).toBe(false);
    expect(await ingestActivityMinute(db, { ...minute, minute: today + 2 * 60_000, channels: [
      { channelId: excluded, total: 20_001 },
    ] }, now)).toBe(false);
  });

  it('authenticates aggregate delivery and keeps it out of the member inbox', async () => {
    const root = 'synthetic-community-stats-key-only';
    const now = today + 2 * hour;
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(secondGuild).run();
    await setActivityStatsEnabled(db, secondGuild, 'messages', true, today);
    const batch = statsMinuteEnvelope(secondGuild, 'messages', today + 60_000,
      summarizeMessageMinute(true, Array<string>(4).fill('300000000000000002')))!;
    const signed = await signCommunityEvent(batch,
      await deriveCommunityGuildKey(root, secondGuild), now);
    const request = (init: RequestInit) => new Request('https://example.test/api/internal/community/events', { method: 'POST', ...init });
    const env = { DB: db, COMMUNITY_INGEST_ROOT: root } as Env;
    expect((await handleCommunityIngest(request({ ...signed, body: signed.body.replace('"total":4', '"total":9') }), env, now)).status).toBe(401);
    expect((await handleCommunityIngest(request(signed), env, now)).status).toBe(204);
    expect((await readActivityStats(db, secondGuild, today, now, now)).messages[0]).toMatchObject({ total: 4 });
    expect(await db.prepare('SELECT COUNT(*) AS count FROM community_event_inbox').first('count')).toBe(0);
  });

  it('reads a counter preview without a write and only renames an unchanged, dedicated channel', async () => {
    const channelId = '300000000000000003';
    const botId = '400000000000000001';
    let name = 'Old count';
    let count = 42;
    let writes = 0;
    const env = { DB: db, DISCORD_CLIENT_ID: botId, DISCORD_BOT_TOKEN: 'fixture-token' } as Env;
    const fetcher: FetchLike = async (input, init) => {
      const url = new URL(String(input));
      if (init?.method === 'PATCH') {
        writes++;
        expect(url.pathname).toBe(`/api/v10/channels/${channelId}`);
        const body = JSON.parse(String(init.body));
        expect(body).toEqual({ name: 'Approx. members: 42' });
        name = body.name;
        return Response.json({ id: channelId, name });
      }
      if (url.pathname.endsWith('/channels')) return Response.json([{ id: channelId, type: 2, name,
        permission_overwrites: [{ id: guildId, type: 0, allow: '1024', deny: '1048576' }],
      }]);
      if (url.pathname.endsWith(botId)) return Response.json({ roles: [] });
      return Response.json({ id: guildId, approximate_member_count: count,
        roles: [{ id: guildId, permissions: '16' }] });
    };
    const template = 'Approx. members: {count}';
    const preview = await previewStatsCounter(env, guildId, channelId, template, fetcher);
    expect(preview).toMatchObject({ currentName: 'Old count', proposedName: 'Approx. members: 42' });
    expect(writes).toBe(0);
    count++;
    await expect(applyStatsCounter(env, guildId, template, preview, fetcher, today)).rejects.toMatchObject({ status: 409 });
    expect(writes).toBe(0);
    count--;
    await applyStatsCounter(env, guildId, template, preview, fetcher, today);
    expect(writes).toBe(1);
    expect(await db.prepare('SELECT outcome FROM community_stats_counters WHERE guild_id = ?').bind(guildId).first('outcome')).toBe('ready');
  });

  it('keeps separate counter bindings and cooldowns for separate channels', async () => {
    const ids = ['300000000000000008', '300000000000000009'];
    const botId = '400000000000000001';
    const names = new Map(ids.map(id => [id, 'Old ' + id]));
    const env = { DB: db, DISCORD_CLIENT_ID: botId, DISCORD_BOT_TOKEN: 'fixture-token' } as Env;
    const requester: FetchLike = async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (init?.method === 'PATCH') {
        const id = path.split('/').pop()!;
        const { name } = JSON.parse(String(init.body)) as { name: string };
        names.set(id, name);
        return Response.json({ id, name });
      }
      if (path.endsWith('/channels')) return Response.json(ids.map(id => ({ id, name: names.get(id), type: 2,
        permission_overwrites: [{ id: secondGuild, type: 0, allow: '1024', deny: '1048576' }] })));
      if (path.endsWith(botId)) return Response.json({ roles: [] });
      return Response.json({ id: secondGuild, approximate_member_count: 25, approximate_presence_count: 12, roles: [{ id: secondGuild, permissions: '16' }] });
    };
    for (const [i, id] of ids.entries()) {
      const template = i === 0 ? 'Members: {count}' : 'Online: {online} / {count}';
      const preview = await previewStatsCounter(env, secondGuild, id, template, requester);
      await applyStatsCounter(env, secondGuild, template, preview, requester, today);
    }
    expect((await db.prepare('SELECT channel_id, expected_name, outcome FROM community_stats_counters WHERE guild_id = ? ORDER BY channel_id')
      .bind(secondGuild).all()).results).toEqual(ids.map((id, i) => ({
        channel_id: id, expected_name: i === 0 ? 'Members: 25' : 'Online: 12 / 25', outcome: 'ready',
      })));
    await expect(previewStatsCounter(env, secondGuild, ids[1], 'Boosts: {boosts}', requester)).rejects.toMatchObject({ status: 503 });
    const updated = await previewStatsCounter(env, secondGuild, ids[0], 'Total {count}', requester);
    await expect(applyStatsCounter(env, secondGuild, 'Total {count}', updated, requester, today + 1))
      .rejects.toMatchObject({ status: 429 });
  });

  it('exercises owner opt-in through signed member delivery, owner read, pause and purge', async () => {
    const target = '100000000000000003';
    const root = 'synthetic-membership-ingest-root-only';
    const csrf = 'synthetic-csrf-token-only';
    const env = { DB: db, COMMUNITY_INGEST_ROOT: root, APP_ORIGIN: 'https://example.test' } as Env;
    const fetcher: FetchLike = vi.fn().mockRejectedValue(new Error('No external request expected'));
    vi.mocked(resolveAuthenticatedSession).mockResolvedValue({
      session: { csrf_token_hash: await sha256Hex(csrf) },
    } as NonNullable<Awaited<ReturnType<typeof resolveAuthenticatedSession>>>);
    const asGuild = (owner: boolean) => vi.mocked(authorizeGuildLive).mockResolvedValue({
      ok: true, guild: { id: target, name: 'Fixture stats guild', owner },
    } as Awaited<ReturnType<typeof authorizeGuildLive>>);
    const route = (method: string, payload?: object, withCsrf = true) => handleCommunityStats(
      new Request(`https://example.test/api/guilds/${target}/stats?days=1`, {
        method,
        headers: { Origin: 'https://example.test', 'X-CSRF-Token': withCsrf ? csrf : 'invalid' },
        body: payload ? JSON.stringify(payload) : undefined,
      }), env, target, fetcher, today + 2 * hour);
    asGuild(false);
    expect((await route('GET')).status).toBe(403);
    asGuild(true);
    expect((await route('PATCH', { enabled: true }, false)).status).toBe(403);
    expect((await route('PATCH', { enabled: true })).status).toBe(204);
    const armed = await (await route('GET')).json();
    expect(armed).toMatchObject({ collectingSince: today + 2 * hour, intakeEnabled: false, buckets: [] });
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(target).run();
    const key = await deriveCommunityGuildKey(root, target);
    const join = membership(target, today + 2 * hour, 'member_join', 5);
    const envelope = await signCommunityEvent(join, key, join.observedAt);
    const request = () => new Request('https://example.test/api/internal/community/events', { ...envelope, method: 'POST' });
    expect((await handleCommunityIngest(request(), env, join.observedAt)).status).toBe(204);
    expect((await handleCommunityIngest(request(), env, join.observedAt)).status).toBe(204);
    const stats = await handleCommunityStats(new Request(`https://example.test/api/guilds/${target}/stats?days=1`),
      env, target, fetcher, today + 2 * hour + 1);
    expect(await stats.json()).toMatchObject({
      intakeEnabled: true, lastMembershipObservation: join.observedAt,
      buckets: [{ bucket_start: today + 2 * hour, joins: 1, leaves: 0 }],
    });
    expect((await route('PATCH', { enabled: false })).status).toBe(204);
    expect((await route('DELETE', { confirmGuildId: secondGuild })).status).toBe(400);
    expect((await route('DELETE', { confirmGuildId: target })).status).toBe(204);
    expect(await readMembershipStats(db, target, today, today + 3 * hour, today + 3 * hour))
      .toEqual({ collectingSince: null, buckets: [] });
  });
});

describe('private activity observations', () => {
  it('projects metadata without reading chat text and omits incomplete coverage', () => {
    const channelId = '300000000000000004';
    const event = { guild_id: guildId, channel_id: channelId, author: { bot: false },
      get content(): never { throw new Error('Do not read chat text'); } };
    expect(statsMessageChannel(event, guildId)).toBe(channelId);
    expect(statsMessageChannel({ guild_id: guildId, channel_id: channelId, author: { bot: true } }, guildId)).toBeNull();
    expect(summarizeMessageMinute(false, [channelId])).toBeNull();
    expect(statsMinuteEnvelope(guildId, 'messages', today, null)).toBeNull();
    expect(summarizeMessageMinute(true, [])).toEqual([]);
    expect(summarizeMessageMinute(true, [channelId, channelId])).toEqual([{ channelId, total: 2 }]);
  });

  it('omits voice activity across a gap and restarts at a fresh snapshot', () => {
    const first = '300000000000000004';
    const second = '300000000000000005';
    expect(summarizeVoiceMinute(today, false, new Map([[memberId, first]]), [])).toBeNull();
    expect(summarizeVoiceMinute(today + 60_000, true, new Map([[memberId, first]]), [
      { memberId, channelId: second, observedAt: today + 80_000 },
    ])).toEqual([{ channelId: first, total: 20_000 }, { channelId: second, total: 40_000 }]);
  });
});
