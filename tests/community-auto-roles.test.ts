import { runJoinRoleReadback } from '../worker/lib/role-delivery-readback';
// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { fileURLToPath, URL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runAutoRoleTick } from '../worker/lib/community-auto-role-tick';
import type { FetchLike } from '../worker/lib/discord-api';
import type { Env } from '../worker/types';
import { forgetPersistentRole, getPersistentRole, listPersistentRoles, rememberPersistentRole, retirePersistentRolesForBan } from '../worker/lib/persistent-role-enrollments';
import type { CommunityEvent } from '../shared/community-events';
import { getAutoRole, previewAutoRole, processAutoRoleJoin, setAutoRole, type AutoRoleDiscord } from '../worker/lib/community-auto-roles';

const guild = '100000000000000001', other = '100000000000000002', member = '200000000000000001';
const role = '300000000000000001', botRole = '300000000000000002', bot = '400000000000000001';
const now = 1_800_000_000_000;
function event(id = guild): CommunityEvent {
  return { version: 1, guildId: id, subjectId: member, kind: 'member_join', observedAt: now, sessionId: 'session', sequence: 1,
    member: { bot: false, pending: false, joinedAt: new Date(now).toISOString(), premiumSince: null, boostKnown: false } };
}
function discord(): AutoRoleDiscord {
  return { load: vi.fn(async (guildId, memberId) => ({
    guild: { id: guildId, name: 'Guild', icon: null, owner_id: '500000000000000001', roles: [
      { id: guildId, name: '@everyone', position: 0, permissions: '1024' },
      { id: role, name: 'Role', position: 1, permissions: '0' },
      { id: botRole, name: 'Bot', position: 2, permissions: '268435456', managed: true },
    ] }, channels: [{ id: '600000000000000001', type: 0, permission_overwrites: [] }],
    bot: { user: { id: bot, username: 'bot' }, roles: [botRole] },
    member: { user: { id: memberId, username: 'member' }, roles: [] },
  })), add: vi.fn().mockResolvedValue('accepted') };
}

describe('auto roles with durable D1 receipts', () => {
  let mf: Miniflare, db: D1Database;
  beforeAll(async () => {
    mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'roles-test' } });
    db = await mf.getD1Database('DB') as unknown as D1Database;
    for (const file of ['0001_initial.sql', '0006_community_event_inbox.sql', '0010_community_auto_roles.sql', '0014_auto_role_join_dispatch.sql', '0016_multiple_auto_role_rules.sql', '0017_persistent_role_enrollments.sql', '0020_join_role_readback.sql']) {
      const sql = await readFile(fileURLToPath(new URL(`../migrations/${file}`, import.meta.url)), 'utf8');
      for (const statement of sql.replace(/^--.*$/gm, '').split(';').filter((s) => s.trim())) await db.prepare(statement).run();
    }
    for (const id of [guild, other]) await db.prepare('INSERT INTO guilds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').bind(id, 'Test', 'x', 'x').run();
  });
  afterAll(async () => { await mf?.dispose(); });

  it('previews, claims a join once, and isolates a second guild', async () => {
    const api = discord();
    await setAutoRole(db, guild, role, true, member, now - 1);
    expect(await previewAutoRole(db, api, guild, member)).toMatchObject({ ok: true, changeRequired: true });
    expect(await processAutoRoleJoin(db, api, event(other), now)).toMatchObject({ status: 'skipped' });
    const results = await Promise.all([processAutoRoleJoin(db, api, event(), now), processAutoRoleJoin(db, api, event(), now)]);
    expect(results.map((result) => result.status).sort()).toEqual(['accepted', 'duplicate_or_changed']);
    expect(api.add).toHaveBeenCalledTimes(1);
    expect(await db.prepare('SELECT status FROM community_auto_role_receipts WHERE guild_id = ?').bind(guild).first()).toEqual({ status: 'accepted' });
  });

  it('never removes an existing manually granted role when settings change', async () => {
    const api = discord();
    const originalLoad = api.load;
    api.load = async (...args) => { const state = await originalLoad(...args); if (state?.member) state.member.roles = [role]; return state; };
    await setAutoRole(db, other, role, true, member, now - 1);
    expect(await previewAutoRole(db, api, other, member)).toMatchObject({ ok: true, changeRequired: false });
    expect(await processAutoRoleJoin(db, api, event(other), now)).toMatchObject({ status: 'skipped' });
    await setAutoRole(db, other, role, false, member, now + 1);
    expect((await getAutoRole(db, other))?.enabled).toBe(0);
    expect(api.add).not.toHaveBeenCalled();
  });

  it('persists uncertainty on a timeout and does not replay', async () => {
    const api = discord();
    vi.mocked(api.add).mockRejectedValue(new Error('timeout'));
    const next = { ...event(), sequence: 2, member: { ...event().member!, joinedAt: new Date(now - 1).toISOString() } };
    await expect(processAutoRoleJoin(db, api, next, now)).rejects.toThrow('timeout');
    expect(await processAutoRoleJoin(db, api, next, now)).toMatchObject({ status: 'duplicate_or_changed' });
    expect(await db.prepare("SELECT status FROM community_auto_role_receipts WHERE guild_id = ? AND status = 'uncertain'").bind(guild).first()).toEqual({ status: 'uncertain' });
  });

  it('stops when the owner disables the feature while Discord state is loading', async () => {
    const api = discord();
    const load = api.load;
    api.load = async (...args) => { const state = await load(...args); await setAutoRole(db, guild, role, false, member, now); return state; };
    const next = { ...event(), member: { ...event().member!, joinedAt: new Date(now - 2).toISOString() } };
    expect(await processAutoRoleJoin(db, api, next, now)).toMatchObject({ status: 'skipped' });
    expect(api.add).not.toHaveBeenCalled();
  });

  it('uses signed-ingest records and assigns only after matching screening and a fresh Discord check', async () => {
    const started = now + 600_000;
    const owner = '500000000000000001';
    const secondRole = '300000000000000009';
    const joinedAt = new Date(started).toISOString();
    await setAutoRole(db, guild, role, true, owner, started - 1);
    await setAutoRole(db, guild, secondRole, true, owner, started - 1);
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(guild).run();
    const put = vi.fn<(path: string) => Promise<Response>>().mockImplementation(async () => new Response(null, { status: 204 }));
    const fetcher: FetchLike = async (input, options) => {
      const path = new URL(String(input)).pathname;
      if (options?.method === 'PUT') return put(path);
      if (path.endsWith('/members/' + member)) return Response.json({ user: { id: member }, roles: [], pending: false, joined_at: joinedAt });
      if (path.endsWith('/members/' + bot)) return Response.json({ user: { id: bot }, roles: [botRole] });
      if (path.endsWith('/channels')) return Response.json([{ id: '600000000000000001', type: 0, permission_overwrites: [] }]);
      return Response.json({ id: guild, owner_id: owner, roles: [
        { id: guild, name: '@everyone', position: 0, permissions: '1024' },
        { id: role, name: 'Members', position: 1, permissions: '0' },
        { id: secondRole, name: 'Regulars', position: 1, permissions: '0' },
        { id: botRole, name: 'Bot', position: 2, permissions: '8' },
      ] });
    };
    const env = { DB: db, DISCORD_CLIENT_ID: bot, DISCORD_BOT_TOKEN: 'fixture-token', COMMUNITY_AUTO_ROLES_ENABLED: 'true' } as Env;
    const writeEvent = (key: string, kind: string, at: number, pending: boolean) => db.prepare(`INSERT INTO community_event_inbox
      (guild_id,event_key,kind,subject_id,observed_at,received_at,member_json) VALUES (?,?,?,?,?,?,?)`)
      .bind(guild, key, kind, member, at, at, JSON.stringify({ ...event().member, joinedAt, pending })).run();
    await writeEvent('join:' + member + ':' + started, 'member_join', started, true);
    expect(await runAutoRoleTick(env, fetcher, started + 1)).toBe(0);
    const completed = started + 24 * 60 * 60_000;
    expect(await runAutoRoleTick(env, fetcher, completed)).toBe(0);
    await writeEvent('screened:1', 'member_update', completed, false);
    expect(await runAutoRoleTick({ ...env, COMMUNITY_AUTO_ROLES_ENABLED: undefined }, fetcher, completed + 3)).toBe(0);
    await Promise.all([runAutoRoleTick(env, fetcher, completed + 3), runAutoRoleTick(env, fetcher, completed + 3)]);
    const prefix = '/api/v10/guilds/' + guild + '/members/' + member + '/roles/';
    expect(put.mock.calls.flat().sort()).toEqual([prefix + role, prefix + secondRole]);
    expect(await runAutoRoleTick(env, fetcher, completed + 4)).toBe(0);
  });

  it('does not revive an expired screening completion or confuse a previous join with a later one', async () => {
    const start = now + 3 * 24 * 60 * 60_000;
    const owner = '500000000000000001';
    const guildId = other;
    await setAutoRole(db, guildId, role, true, owner, start - 1);
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(guildId).run();
    const first = '200000000000000002', second = '200000000000000003';
    const evidence = (user: string, key: string, type: string, at: number, join: number, pending: boolean) =>
      db.prepare(`INSERT INTO community_event_inbox
        (guild_id,event_key,kind,subject_id,observed_at,received_at,member_json) VALUES (?,?,?,?,?,?,?)`)
        .bind(guildId, key, type, user, at, at, type === 'member_leave' ? null :
          JSON.stringify({ ...event().member, joinedAt: new Date(join).toISOString(), pending })).run();
    await evidence(first, 'join:' + first + ':' + start, 'member_join', start, start, true);
    await evidence(first, 'old-finished', 'member_update', start + 5, start, false);
    await evidence(first, 'unrelated-profile-update', 'member_update', start + 950_000, start, false);
    await evidence(second, 'join:' + second + ':' + start, 'member_join', start, start, true);
    await evidence(second, 'left', 'member_leave', start + 30, start, true);
    const rejoinAt = start + 900_000;
    await evidence(second, 'join:' + second + ':' + rejoinAt, 'member_join', rejoinAt, rejoinAt, true);
    await evidence(second, 'previous-join-update', 'member_update', start + 950_000, start, false);
    const fetcher = vi.fn();
    const env = { DB: db, COMMUNITY_AUTO_ROLES_ENABLED: 'true' } as Env;
    expect(await runAutoRoleTick(env, fetcher, start + 950_001)).toBe(0);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('drains a burst over multiple ticks without duplicating or skipping eligible joins', async () => {
    const time = now + 10 * 24 * 60 * 60_000;
    const owner = '500000000000000001';
    const guildId = '100000000000000003';
    await db.prepare('INSERT INTO guilds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .bind(guildId, 'Burst fixtures', 'x', 'x').run();
    await setAutoRole(db, guildId, role, true, owner, time - 1);
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(guildId).run();
    const users = Array.from({ length: 6 }, (_, i) => '20000000000000000' + (i + 1));
    const joinedAt = new Date(time).toISOString();
    for (const user of users) {
      await db.prepare(`INSERT INTO community_event_inbox
        (guild_id,event_key,kind,subject_id,observed_at,received_at,member_json) VALUES (?,?,?,?,?,?,?)`)
        .bind(guildId, 'join:' + user + ':' + time, 'member_join', user, time, time,
          JSON.stringify({ ...event().member, joinedAt })).run();
    }
    const writes = new Set<string>();
    const fetcher: FetchLike = async (input, options) => {
      const path = new URL(String(input)).pathname;
      if (options?.method === 'PUT') {
        const id = path.split('/').at(-3)!;
        expect(users).toContain(id); expect(writes.has(id)).toBe(false);
        writes.add(id); return new Response(null, { status: 204 });
      }
      if (path.endsWith('/members/' + bot)) return Response.json({ user: { id: bot }, roles: [botRole] });
      if (path.includes('/members/')) return Response.json({ user: { id: path.split('/').at(-1) },
        roles: [], pending: false, joined_at: joinedAt });
      if (path.endsWith('/channels')) return Response.json([{ id: '600000000000000001', type: 0, permission_overwrites: [] }]);
      return Response.json({ id: guildId, owner_id: owner, roles: [
        { id: guildId, name: '@everyone', position: 0, permissions: '1024' },
        { id: role, name: 'Members', position: 1, permissions: '0' },
        { id: botRole, name: 'Bot', position: 2, permissions: '8' },
      ] });
    };
    const env = { DB: db, DISCORD_CLIENT_ID: bot, DISCORD_BOT_TOKEN: 'fixture-token', COMMUNITY_AUTO_ROLES_ENABLED: 'true' } as Env;
    expect(await runAutoRoleTick(env, fetcher, time + 1)).toBe(4);
    expect(await runAutoRoleTick(env, fetcher, time + 60_000)).toBe(2);
    expect(await runAutoRoleTick(env, fetcher, time + 120_000)).toBe(0);
    expect([...writes].sort()).toEqual(users);
  });

  it.each(['read', 'write', 'disabled'] as const)('handles a definite %s throttle without losing the join or granting stale roles', async (stage) => {
    const time = now + 20 * 24 * 60 * 60_000;
    const guildId = '11000000000000000' + ({ read: 1, write: 2, disabled: 3 }[stage]);
    const owner = '500000000000000001';
    const joinedAt = new Date(time).toISOString();
    const eventKey = 'join:' + member + ':' + time;
    await db.prepare('DELETE FROM auto_role_dispatch_backoff').run();
    await db.prepare('INSERT INTO guilds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .bind(guildId, 'Throttle fixtures', 'x', 'x').run();
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(guildId).run();
    await setAutoRole(db, guildId, role, true, owner, time - 1);
    await db.prepare(`INSERT INTO community_event_inbox
      (guild_id,event_key,kind,subject_id,observed_at,received_at,member_json) VALUES (?,?,?,?,?,?,?)`)
      .bind(guildId, eventKey, 'member_join', member, time, time, JSON.stringify({ ...event().member, joinedAt })).run();
    let throttled = false;
    let writes = 0, reads = 0;
    const fetcher: FetchLike = async (input, options) => {
      const path = new URL(String(input)).pathname;
      const limited = () => {
        throttled = true;
        return Response.json({ retry_after: 95 }, { status: 429 });
      };
      if (options?.method === 'PUT') {
        writes++;
        if (!throttled && stage !== 'read') return limited();
        return new Response(null, { status: 204 });
      }
      reads++;
      if (path.endsWith('/members/' + bot)) return Response.json({ user: { id: bot }, roles: [botRole] });
      if (path.includes('/members/')) {
        if (!throttled && stage === 'read') return limited();
        return Response.json({ user: { id: member }, roles: [], pending: false, joined_at: joinedAt });
      }
      if (path.endsWith('/channels')) return Response.json([{ id: '600000000000000001', type: 0, permission_overwrites: [] }]);
      return Response.json({ id: guildId, owner_id: owner, roles: [
        { id: guildId, name: '@everyone', position: 0, permissions: '1024' },
        { id: role, name: 'Members', position: 1, permissions: '0' },
        { id: botRole, name: 'Bot', position: 2, permissions: '8' },
      ] });
    };
    const env = { DB: db, DISCORD_CLIENT_ID: bot, DISCORD_BOT_TOKEN: 'fixture-token', COMMUNITY_AUTO_ROLES_ENABLED: 'true' } as Env;
    const receipt = () => db.prepare('SELECT status FROM community_auto_role_receipts WHERE guild_id=? AND event_key=?')
      .bind(guildId, eventKey).first<string>('status');
    expect(await runAutoRoleTick(env, fetcher, time + 1)).toBe(1);
    expect(throttled).toBe(true);
    expect(writes).toBe(stage === 'read' ? 0 : 1);
    const initialReads = reads;
    expect(await receipt()).toBeNull();
    expect(await runAutoRoleTick(env, fetcher, time + 60_000)).toBe(0);
    expect(reads).toBe(initialReads);
    if (stage === 'disabled') await setAutoRole(db, guildId, role, false, owner, time + 90_000);
    await Promise.all([runAutoRoleTick(env, fetcher, time + 95_001), runAutoRoleTick(env, fetcher, time + 95_001)]);
    if (stage === 'disabled') {
      expect(await receipt()).toBeNull();
      expect(reads).toBe(initialReads);
      expect(writes).toBe(1);
    } else {
      expect(writes).toBe(stage === 'read' ? 1 : 2);
      expect(reads).toBeGreaterThan(initialReads);
      expect(await receipt()).toBe('accepted');
    }
    await db.prepare('DELETE FROM guilds WHERE id=?').bind(guildId).run();
  });

  it('restores an explicitly enrolled ordinary role once on a screened rejoin, even if Auto Roles also enables it', async () => {
    const guildId = '120000000000000001', unrelated = '220000000000000002';
    const owner = '500000000000000001';
    const time = now + 30 * 86_400_000;
    const joinedAt = new Date(time).toISOString();
    await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guildId, 'Persistent', 'x', 'x').run();
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(guildId).run();
    expect(await rememberPersistentRole(db, { guildId, memberId: member, roleId: role, ownerId: owner,
      joinedAt: time - 2000, days: 7, now: time - 1000 })).toBe(true);
    expect(await getPersistentRole(db, other, member, role)).toBeNull();
    for (const id of [member, unrelated]) await db.prepare(`INSERT INTO community_event_inbox
      (guild_id,event_key,kind,subject_id,observed_at,received_at,member_json) VALUES (?,?,?,?,?,?,?)`)
      .bind(guildId, 'join:' + id + ':' + time, 'member_join', id, time, time,
        JSON.stringify({ ...event().member, joinedAt })).run();
    const put = vi.fn(async () => new Response(null, { status: 204 }));
    const fetcher: FetchLike = async (input, options) => {
      const path = new URL(String(input)).pathname;
      if (options?.method === 'PUT') {
        expect(path).toContain('/members/' + member + '/roles/' + role);
        expect(new Headers(options.headers).get('x-audit-log-reason')).toBe('Intendant Persistent Roles');
        return put();
      }
      if (path.endsWith('/members/' + bot)) return Response.json({ user: { id: bot }, roles: [botRole] });
      if (path.includes('/members/')) return Response.json({ user: { id: path.split('/').at(-1) }, roles: [], pending: false, joined_at: joinedAt });
      if (path.endsWith('/channels')) return Response.json([{ id: '600000000000000001', type: 0, permission_overwrites: [] }]);
      return Response.json({ id: guildId, owner_id: owner, roles: [
        { id: guildId, name: '@everyone', position: 0, permissions: '1024' },
        { id: role, name: 'Participant', position: 1, permissions: '0' },
        { id: botRole, name: 'Bot', position: 2, permissions: '8' },
      ] });
    };
    const env = { DB: db, DISCORD_CLIENT_ID: bot, DISCORD_BOT_TOKEN: 'fixture-token' } as Env;
    expect(await runAutoRoleTick(env, fetcher, time + 1)).toBe(0);
    expect(await runAutoRoleTick({ ...env, COMMUNITY_PERSISTENT_ROLES_ENABLED: 'true' }, fetcher, time + 2)).toBe(1);
    await setAutoRole(db, guildId, role, true, owner, time - 1);
    // The one receipt covers this exact member/role/join under both sources.
    const dupe = { ...event(guildId), observedAt: time, member: { ...event().member!, joinedAt } };
    expect(await processAutoRoleJoin(db, discord(), dupe, time + 2, true, time, role)).toMatchObject({ status: 'duplicate_or_changed' });
    expect(await db.prepare("SELECT source,status FROM community_auto_role_receipts WHERE guild_id=? AND member_id=?")
      .bind(guildId, member).first()).toEqual({ source: 'persistent', status: 'accepted' });
    await forgetPersistentRole(db, guildId, member, role);
    expect(await getPersistentRole(db, guildId, member, role)).toBeNull();
    await setAutoRole(db, guildId, role, false, owner, time + 3);
    expect(await runAutoRoleTick({ ...env, COMMUNITY_PERSISTENT_ROLES_ENABLED: 'true', COMMUNITY_AUTO_ROLES_ENABLED: 'true' }, fetcher, time + 4)).toBe(0);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('ignores stale and expired registrations, and a verified ban revokes only the affected member', async () => {
    const guildId = '120000000000000002', unrelated = '220000000000000003';
    const owner = '500000000000000001';
    const time = now + 40 * 86_400_000;
    const starter = { guildId, memberId: member, roleId: role, ownerId: owner, joinedAt: time - 1000, days: 1, now: time };
    await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guildId, 'Persistent', 'x', 'x').run();
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(guildId).run();
    await rememberPersistentRole(db, starter);
    await rememberPersistentRole(db, { ...starter, memberId: unrelated });
    const current = { ...event(guildId), observedAt: time + 100, member: { ...event().member!, joinedAt: new Date(starter.joinedAt).toISOString() } };
    const api = discord();
    expect(await processAutoRoleJoin(db, api, current, time + 101, true, time + 100, role, 'persistent')).toMatchObject({ status: 'skipped' });
    const later = time + 86_400_001;
    expect(await processAutoRoleJoin(db, api, { ...current, observedAt: later,
      member: { ...current.member, joinedAt: new Date(later).toISOString() } }, later, true, later, role, 'persistent')).toMatchObject({ status: 'skipped' });
    const banAt = time + 200;
    const ban = (key: string, at: number) => db.prepare(`INSERT INTO community_event_inbox
      (guild_id,event_key,kind,subject_id,observed_at,received_at) VALUES (?,?,?,?,?,?)`).bind(guildId, key, 'ban_add', member, at, time);
    await retirePersistentRolesForBan(db, guildId, member, 'unverified', banAt).run();
    expect(await getPersistentRole(db, guildId, member, role)).not.toBeNull();
    await db.batch([ban('old-ban', time - 500), retirePersistentRolesForBan(db, guildId, member, 'old-ban', time - 500)]);
    expect(await getPersistentRole(db, guildId, member, role)).not.toBeNull();
    await db.batch([ban('ban-event', banAt), retirePersistentRolesForBan(db, guildId, member, 'ban-event', banAt)]);
    expect(await getPersistentRole(db, guildId, member, role)).toBeNull();
    expect(await rememberPersistentRole(db, { ...starter, now: banAt + 1 })).toBe(false);
    expect((await listPersistentRoles(db, guildId, ['', ''])).enrollments.map(item => item.member_id)).toEqual([unrelated]);
    expect(api.add).not.toHaveBeenCalled();
  });

  it('reads back an ambiguous join grant without retrying a Discord mutation or assuming who added it', async () => {
    const guildId = '150000000000000001';
    const time = now + 50 * 86_400_000;
    await db.prepare("INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,'Review','x','x')").bind(guildId).run();
    await db.prepare('INSERT INTO community_event_intake (guild_id,enabled) VALUES (?,1)').bind(guildId).run();
    await db.prepare(`INSERT INTO community_auto_role_receipts
      (guild_id,event_key,member_id,role_id,config_revision,status,created_at,updated_at)
      VALUES (?,?,?,?,1,'uncertain',?,?)`).bind(guildId, 'join:' + member + ':' + time, member, role, time, time).run();
    const api = vi.fn<FetchLike>(async (_input, options) => {
      expect(options?.method).toBeUndefined();
      return Response.json({ user: { id: member }, roles: [role], joined_at: new Date(time).toISOString() });
    });
    const env = { DB: db, DISCORD_BOT_TOKEN: 'test-token', COMMUNITY_AUTO_ROLES_ENABLED: 'true' } as Env;
    expect(await runJoinRoleReadback(env, api, time + 59_999)).toBe(0);
    expect(await runJoinRoleReadback(env, api, time + 60_000)).toBe(1);
    expect(await runJoinRoleReadback(env, api, time + 120_000)).toBe(0);
    expect(api).toHaveBeenCalledTimes(1);
    expect(await db.prepare('SELECT status,readback FROM community_auto_role_receipts WHERE guild_id=?').bind(guildId).first())
      .toEqual({ status: 'uncertain', readback: 'present' });
  });

});
