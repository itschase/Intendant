import { readdir, readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FetchLike } from '../worker/lib/discord-api';
import { configureCounterRefresh, runStatsCounterRefresh } from '../worker/lib/stats-counter-refresh';
import type { Env } from '../worker/types';

const now = 1_800_000_000_000;
const guild = '170000000000000001', owner = '170000000000000002', botId = '170000000000000003', role = '170000000000000004';
const channel = '170000000000000005';
const cadence = 15 * 60_000;
const currentName = 'Members: 100';

describe('automatic statistics channels', () => {
  let mf: Miniflare, db: D1Database, env: Env;
  beforeAll(async () => {
    mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'counters' } });
    db = await mf.getD1Database('DB') as unknown as D1Database;
    const dir = new URL('../migrations/', import.meta.url);
    for (const name of (await readdir(dir)).sort()) {
      const sql = await readFile(new URL(name, dir), 'utf8');
      for (const statement of sql.replace(/^--.*$/gm, '').split(';').filter(s => s.trim())) await db.prepare(statement).run();
    }
    await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guild, 'Fixture', 'x', 'x').run();
    env = { DB: db, DISCORD_CLIENT_ID: botId, DISCORD_BOT_TOKEN: 'fixture', COMMUNITY_COUNTER_REFRESH_ENABLED: 'true' };
  });
  afterAll(async () => { await mf?.dispose(); });

  async function binding(at: number) {
    await db.prepare('DELETE FROM community_stats_counters WHERE guild_id=?').bind(guild).run();
    await db.prepare('DELETE FROM auto_role_dispatch_backoff').run();
    await db.prepare(`INSERT INTO community_stats_counters (guild_id,channel_id,template,expected_name,next_attempt_at,outcome)
      VALUES (?,?,?,?,?,'ready')`).bind(guild, channel, 'Members: {count}', currentName, 0).run();
    await configureCounterRefresh(db, guild, channel, owner, 15, at);
  }
  function discord(fixture: { name: string; count: number; ownerId?: string; response?: 'throttle' | 'lost' }) {
    let writes = 0;
    const fetcher: FetchLike = async (input, init) => {
      const url = new URL(String(input));
      if (init?.method === 'PATCH') {
        writes++;
        if (fixture.response === 'throttle') return Response.json({ retry_after: 30 }, { status: 429 });
        if (fixture.response === 'lost') throw new Error('lost response');
        fixture.name = (JSON.parse(String(init.body)) as { name: string }).name;
        return Response.json({ id: channel, name: fixture.name });
      }
      if (url.searchParams.has('with_counts')) return Response.json({ id: guild, approximate_member_count: fixture.count });
      if (url.pathname.endsWith('/channels')) return Response.json([{ id: channel, type: 2, name: fixture.name,
        permission_overwrites: [{ id: guild, type: 0, allow: '1024', deny: '1048576' }] }]);
      if (url.pathname.endsWith('/members/' + botId)) return Response.json({ user: { id: botId }, roles: [role] });
      return Response.json({ id: guild, owner_id: fixture.ownerId ?? owner, roles: [
        { id: guild, position: 0, permissions: '1024' }, { id: role, position: 1, permissions: '8' },
      ] });
    };
    return { fetcher, writes: () => writes };
  }
  const state = () => db.prepare(`SELECT outcome,expected_name,refresh_due_at,refresh_error
    FROM community_stats_counters WHERE guild_id=? AND channel_id=?`).bind(guild, channel).first();
  it('requires opt-in, verifies a live locked channel, and changes a name at most once across overlapping ticks', async () => {
    await binding(now);
    const sim = discord({ name: currentName, count: 124 });
    expect(await runStatsCounterRefresh({ ...env, COMMUNITY_COUNTER_REFRESH_ENABLED: undefined }, sim.fetcher, now + cadence)).toBe(0);
    expect(await runStatsCounterRefresh(env, sim.fetcher, now + cadence - 1)).toBe(0);
    await Promise.all([runStatsCounterRefresh(env, sim.fetcher, now + cadence), runStatsCounterRefresh(env, sim.fetcher, now + cadence)]);
    expect(sim.writes()).toBe(1);
    expect(await state()).toMatchObject({ outcome: 'ready', expected_name: 'Members: 124', refresh_due_at: now + 2 * cadence });
    expect(await runStatsCounterRefresh(env, sim.fetcher, now + 2 * cadence)).toBe(1);
    expect(sim.writes()).toBe(1);
  });
  it.each(['manual rename', 'owner change'] as const)('pauses rather than overriding a %s', async (reason) => {
    await binding(now);
    const sim = discord({ name: reason === 'manual rename' ? 'Owner note' : currentName,
      count: 120, ownerId: reason === 'owner change' ? channel : owner });
    expect(await runStatsCounterRefresh(env, sim.fetcher, now + cadence)).toBe(1);
    expect(sim.writes()).toBe(0);
    expect(await state()).toMatchObject({ outcome: 'ready', refresh_due_at: null, refresh_error: expect.any(String) });
  });
  it('backs off on a definite rate limit, but pauses without retry after an ambiguous patch', async () => {
    await binding(now);
    const data = { name: currentName, count: 125, response: 'throttle' as 'throttle' | 'lost' };
    const sim = discord(data);
    expect(await runStatsCounterRefresh(env, sim.fetcher, now + cadence)).toBe(1);
    expect(await state()).toMatchObject({ outcome: 'ready', expected_name: currentName });
    expect(await runStatsCounterRefresh(env, sim.fetcher, now + cadence + 30_000)).toBe(0);
    data.response = 'lost';
    expect(await runStatsCounterRefresh(env, sim.fetcher, now + cadence + 600_000)).toBe(1);
    expect(await state()).toMatchObject({ outcome: 'uncertain', refresh_due_at: null });
    expect(await runStatsCounterRefresh(env, sim.fetcher, now + 3 * cadence)).toBe(0);
    expect(sim.writes()).toBe(2);
  });
});
