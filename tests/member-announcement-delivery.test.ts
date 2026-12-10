// @vitest-environment node

import { readFile, readdir } from 'node:fs/promises';
import { URL as NodeURL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHostAnnouncementCoordinator } from '../scripts/community-gateway-host';
import { createCommunityIntakeDelivery } from '../shared/community-gateway-adapters';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { sentWithoutAnnouncementArtworkCode } from '../shared/announcement-artwork-fallback';
import { bannerInlineTemplateId, bannerPlainDraft, photoDefaults } from '../shared/announcement-design';
import { departureCorrelationMs, type AnnouncementEventKind } from '../shared/announcement-events';
import { deriveCommunityGuildKey, signCommunityEvent, signReceiverDiscovery } from '../shared/community-ingest-auth';
import { normalizeCommunityDispatch, type CommunityEvent } from '../shared/community-events';
import { createAnnouncementDispatchWake } from '../worker/lib/announcement-dispatch-wake';
import { runAnnouncementTick } from '../worker/lib/announcement-tick';
import { enqueueSubjectAnnouncements } from '../worker/lib/announcement-queue';
import type { FetchLike } from '../worker/lib/discord-api';
import { handleCommunityIngest, persistCommunityMemberEvent } from '../worker/routes/community-ingest';
import { handleReceiverPairing } from '../worker/routes/community-receiver-pairing';
import type { Env } from '../worker/types';

const guild = '100000000000000001', foreignGuild = '100000000000000002';
const owner = '200000000000000001', bot = '300000000000000001', botRole = '300000000000000002';
const welcomeChannel = '400000000000000001', privateChannel = '400000000000000002';
const start = 1_800_000_000_000;
const intakeRoot = 'fixture-announcement-ingress-root-not-production';
const rootTime = new Date(start).toISOString();
const member = (number: number) => String(500000000000000000n + BigInt(number));
const kinds = ['join', 'leave', 'boost', 'ban'] as const;

type Post = { channel: string; content: string; allowed_mentions?: unknown };

describe('member announcements from durable Gateway intake to mocked Discord', () => {
  let mf: Miniflare;
  let db: D1Database;
  let env: Env;
  let posts: Post[];
  let unexpectedDiscordCalls: string[];

  const fetcher: FetchLike = async (input, init) => {
    const u = new URL(String(input));
    const api = u.pathname.replace(/^\/api\/v10/, '');
    const method = init?.method ?? 'GET';
    if (u.origin !== 'https://discord.com') {
      unexpectedDiscordCalls.push(method + ' ' + u.origin + api);
      throw new Error('Fixture has no outbound networking');
    }
    if (method === 'GET' && api === '/guilds/' + guild) return Response.json({
      id: guild, owner_id: owner, name: 'Fixture guild', icon: null,
      roles: [
        { id: guild, name: '@everyone', position: 0, permissions: '1024' },
        { id: botRole, name: 'Fixture bot role', position: 1, permissions: '8' },
      ],
    });
    if (method === 'GET' && api === '/guilds/' + guild + '/members/' + bot) {
      return Response.json({ user: { id: bot, username: 'fixture-bot' }, roles: [botRole] });
    }
    if (method === 'GET' && api === '/guilds/' + guild + '/channels') return Response.json([
      { id: welcomeChannel, guild_id: guild, type: 0, permission_overwrites: [] },
      { id: privateChannel, guild_id: guild, type: 0, permission_overwrites: [{ id: guild, type: 0, allow: '0', deny: '1024' }] },
    ]);
    for (const channel of [welcomeChannel, privateChannel]) {
      if (method !== 'POST' || api !== '/channels/' + channel + '/messages') continue;
      const body = JSON.parse(String(init?.body instanceof FormData ? init.body.get('payload_json') : init?.body)) as Omit<Post, 'channel'>;
      posts.push({ ...body, channel });
      return Response.json({ id: String(700000000000000000n + BigInt(posts.length)) });
    }
    unexpectedDiscordCalls.push(method + ' ' + api);
    return new Response(null, { status: 403 });
  };

  beforeAll(async () => {
    mf = new Miniflare({
      modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'member-announcement-fixtures' },
    });
    db = await mf.getD1Database('DB') as unknown as D1Database;
    const migrations = new NodeURL('../migrations/', import.meta.url);
    for (const name of (await readdir(migrations)).filter((file) => file.endsWith('.sql')).sort()) {
      const sql = await readFile(new NodeURL(name, migrations), 'utf8');
      const statements = sql.replace(/^--.*$/gm, '').split(';').filter((s) => s.trim());
      await db.batch(statements.map((statement) => db.prepare(statement)));
    }
    env = { DB: db, COMMUNITY_GATEWAY_GUILD_ID: guild, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true',
      DISCORD_CLIENT_ID: bot, DISCORD_BOT_TOKEN: 'synthetic-token-for-test-no-Discord-access' } as Env;
  });
  afterAll(async () => { await mf?.dispose(); });

  beforeEach(async () => {
    posts = [];
    unexpectedDiscordCalls = [];
    await db.batch([
      db.prepare('DELETE FROM announcement_deliveries'),
      db.prepare('DELETE FROM announcement_guild_backoff'),
      db.prepare('DELETE FROM announcement_work'),
      db.prepare('DELETE FROM announcement_rules'),
      db.prepare('DELETE FROM community_event_inbox'),
      db.prepare('DELETE FROM community_event_intake'),
      db.prepare('DELETE FROM guilds'),
    ]);
    for (const id of [guild, foreignGuild]) {
      await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)')
        .bind(id, 'Fixture guild', rootTime, rootTime).run();
      await db.prepare('INSERT INTO community_event_intake (guild_id,enabled) VALUES (?,1)').bind(id).run();
    }
    const templateId = bannerInlineTemplateId(guild), revisionId = 'fixture-inline-revision';
    // Match the inline message snapshot produced by the announcement editor.
    await db.batch([
      db.prepare("INSERT INTO embed_templates (id,guild_id,name,category,message_mode,draft_payload_json,draft_sample_vars_json,created_by_user_id,updated_by_user_id,created_at,updated_at) VALUES (?,?,'Fixture announcements','announcement','classic','{}','{}',?,?,?,?)")
        .bind(templateId, guild, owner, owner, rootTime, rootTime),
      db.prepare("INSERT INTO embed_template_revisions (id,guild_id,template_id,version,message_mode,payload_json,sample_vars_json,created_by_user_id,created_at) VALUES (?,?,?,1,'classic',?,?,?,?)")
        .bind(revisionId, guild, templateId, JSON.stringify(bannerPlainDraft('{event.type}: {member.name}')),
          JSON.stringify({ __announcementMode: 'plain' }), owner, rootTime),
    ]);
    for (const kind of kinds) {
      await db.prepare('INSERT INTO announcement_rules (guild_id,id,name,kind,enabled,wait_for_screening,channel_id,template_id,revision_id,published_by,published_at) VALUES (?,?,?,?,1,1,?,?,?,?,?)')
        .bind(guild, 'announcement-' + kind, kind, kind, kind === 'ban' ? privateChannel : welcomeChannel,
          templateId, revisionId, owner, start - 1).run();
    }
  });

  it('pairs one managed server using a scoped key without recording any event or waking delivery', async () => {
    const receiverEnv = { ...env, COMMUNITY_INGEST_ROOT: undefined, GATEWAY_TOKEN: 'ab'.repeat(32) };
    const key = await deriveCommunityGuildKey(receiverEnv.GATEWAY_TOKEN, guild);
    const w = vi.fn();
    const probe = async (target: string, signingKey = key, at = start) => {
      const proof = await signCommunityEvent({ version: 1, type: 'receiver_check', guildId: target }, signingKey, at);
      return handleCommunityIngest(new Request('https://fixture.example/api/internal/community/events', {
        method: 'POST', ...proof,
      }), receiverEnv, start, { fetcher, waitUntil: w });
    };
    expect((await probe(guild)).status).toBe(204);
    expect((await probe(guild, new Uint8Array(32).buffer)).status).toBe(401);
    expect((await probe(guild, key, start - 301_000)).status).toBe(401);
    expect((await probe(foreignGuild)).status).toBe(404);
    await db.prepare('UPDATE community_event_intake SET enabled = 0 WHERE guild_id = ?').bind(guild).run();
    expect((await probe(guild)).status).toBe(409);
    expect(w).not.toHaveBeenCalled();
    expect(posts).toHaveLength(0);
    expect(unexpectedDiscordCalls).toHaveLength(0);
    expect(await db.prepare('SELECT COUNT(*) AS total FROM community_event_inbox').first('total')).toBe(0);
  });

  it('uses the scoped key for a real join envelope without falling back to the legacy root', async () => {
    const receiverEnv = { ...env, COMMUNITY_INGEST_ROOT: undefined, GATEWAY_TOKEN: 'ab'.repeat(32) };
    const key = await deriveCommunityGuildKey(receiverEnv.GATEWAY_TOKEN, guild);
    const welcomed = normalizeCommunityDispatch({
      op: 0, t: 'GUILD_MEMBER_ADD', s: 1,
      d: { guild_id: guild, user: { id: member(13), username: 'FixtureMember13' }, joined_at: rootTime, pending: false },
    }, 'scoped-receiver', start)!;
    const proof = await signCommunityEvent(welcomed, key, start);
    const queue: Promise<unknown>[] = [];
    for (let i = 0; i < 2; i++) {
      expect((await handleCommunityIngest(new Request('https://fixture.example/api/internal/community/events', {
        method: 'POST', ...proof,
      }), receiverEnv, start, { fetcher, waitUntil: (p) => queue.push(p) })).status).toBe(204);
      await Promise.all(queue);
    }
    expect(queue).toHaveLength(1);
    expect(posts).toEqual([expect.objectContaining({ channel: welcomeChannel, content: 'join: FixtureMember13' })]);
  });

  it('discovers opted-in servers from a signed host check without exposing an unscoped server or posting', async () => {
    const hostKey = 'bc'.repeat(32);
    const settings = { ...env, GATEWAY_TOKEN: hostKey };
    const probe = async (root: string, at = start, supplied = settings) =>
      handleReceiverPairing(new Request('https://fixture.example/api/internal/community/receiver', {
        method: 'POST', headers: await signReceiverDiscovery(root, at),
      }), supplied, start);
    const response = await probe(hostKey);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ version: 1, guildIds: [guild] });
    expect((await probe('df'.repeat(32))).status).toBe(401);
    expect((await probe(hostKey, start - 91_000)).status).toBe(401);
    expect((await probe(hostKey, start, { ...settings, GATEWAY_TOKEN: '' })).status).toBe(404);
    await db.prepare('UPDATE community_event_intake SET enabled = 0 WHERE guild_id = ?').bind(guild).run();
    expect(await (await probe(hostKey)).json()).toEqual({ version: 1, guildIds: [] });
    expect(posts).toHaveLength(0);
    expect(unexpectedDiscordCalls).toHaveLength(0);
    expect(await db.prepare('SELECT COUNT(*) AS total FROM community_event_inbox').first('total')).toBe(0);
  });

  it('enrolls installed servers with live announcements without a hard-coded server ID', async () => {
    const hostKey = 'ab'.repeat(32);
    const settings = { ...env, GATEWAY_TOKEN: hostKey, COMMUNITY_GATEWAY_GUILD_ID: foreignGuild,
      COMMUNITY_GATEWAY_SCOPE: 'installed' };
    await db.prepare('UPDATE guilds SET installed_at = ? WHERE id = ?').bind(rootTime, guild).run();
    await db.prepare('DELETE FROM community_event_intake WHERE guild_id = ?').bind(guild).run();
    const enrollment = await readFile(new NodeURL('../migrations/0038_announcement_installed_servers.sql', import.meta.url), 'utf8');
    await db.prepare(enrollment).run();
    const directory = await handleReceiverPairing(new Request('https://fixture.example/api/internal/community/receiver', {
      method: 'POST', headers: await signReceiverDiscovery(hostKey, start),
    }), settings, start);
    expect(await directory.json()).toEqual({ version: 1, guildIds: [guild] });
    const pending: Promise<unknown>[] = [];
    async function join(id: string, n: number) {
      const event = normalizeCommunityDispatch({
        op: 0, t: 'GUILD_MEMBER_ADD', s: n,
        d: { guild_id: id, user: { id: member(n), username: 'FixtureMember' + n }, joined_at: rootTime, pending: false },
      }, 'installed-scope', start)!;
      const key = await deriveCommunityGuildKey(hostKey, id);
      return handleCommunityIngest(new Request('https://fixture.example/api/internal/community/events', {
        method: 'POST', ...await signCommunityEvent(event, key, start),
      }), settings, start, { fetcher, waitUntil: p => pending.push(p) });
    }
    await join(foreignGuild, 91);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM community_event_inbox WHERE guild_id=?').bind(foreignGuild).first('count')).toBe(0);
    expect((await join(guild, 92)).status).toBe(204);
    await Promise.all(pending);
    expect(posts).toEqual([expect.objectContaining({ channel: welcomeChannel, content: 'join: FixtureMember92' })]);
  });

  async function frame(
    type: string, sequence: number, n: number, at: number,
    fields: Record<string, unknown> = {}, scope = guild, session = 'fixture-gateway', replayed = false,
  ) {
    const event = normalizeCommunityDispatch({
      op: 0, t: type, s: sequence,
      d: { guild_id: scope, user: { id: member(n), username: 'FixtureMember' + n }, ...fields },
    }, session, at);
    if (!event) throw new Error('Invalid fixture dispatch ' + type);
    // Persist via the same scoped helper used by signed HTTP intake.
    await persistCommunityMemberEvent(env, replayed ? { ...event, replayed: true } : event, at, true);
  }

  async function signedIntake(event: CommunityEvent, settings: Env, dispatcher = fetcher, at = start) {
    const key = await deriveCommunityGuildKey(intakeRoot, event.guildId);
    const signed = await signCommunityEvent(event, key, at);
    const pending: Promise<unknown>[] = [];
    const response = await handleCommunityIngest(new Request('https://fixture.example/api/internal/community/events', {
      method: 'POST', ...signed,
    }), settings, at, { fetcher: dispatcher, waitUntil: (promise) => pending.push(promise) });
    expect(response.status).toBe(204);
    await Promise.all(pending);
    return pending.length;
  }

  const wake = (at: number, settings = env) => runAnnouncementTick(settings, fetcher, at);

  async function receipts() {
    return (await db.prepare('SELECT rule_id, subject_id, status, attempted_at, attempt_count, discord_message_id FROM announcement_deliveries WHERE guild_id = ? ORDER BY attempted_at, rule_id, subject_id')
      .bind(guild).all()).results;
  }

  function accepted(kind: AnnouncementEventKind, n: number, at: number) {
    return {
      rule_id: 'announcement-' + kind, subject_id: member(n), status: 'sent', attempted_at: at,
      attempt_count: 1, discord_message_id: expect.stringMatching(/^7[0-9]{17}$/),
    };
  }


  it.each([
    { optedIn: true, content: '{event.type}: {member.name}', post: true, note: sentWithoutAnnouncementArtworkCode },
    { optedIn: false, content: '{event.type}: {member.name}', post: false, note: 'ARTWORK_RENDER_FAILED' },
    { optedIn: true, content: '', post: false, note: 'ARTWORK_RENDER_FAILED' },
  ])('handles missing banner assets safely ($optedIn, post: $post)', async ({ optedIn, content, post, note }) => {
    const artwork = {
      ...defaultAnnouncementArtwork, layout: 'text-only', backgroundImage: { assetId: 'fixture-missing' },
      ...(optedIn ? { sendWithoutArtworkOnFailure: true } : {}),
    };
    await db.prepare("UPDATE announcement_rules SET artwork_json=? WHERE guild_id=? AND kind='join'")
      .bind(JSON.stringify(artwork), guild).run();
    await db.prepare("UPDATE embed_template_revisions SET payload_json=? WHERE guild_id=?")
      .bind(JSON.stringify(bannerPlainDraft(content)), guild).run();
    await frame('GUILD_MEMBER_ADD', 1, 1, start, { joined_at: rootTime, pending: false });
    await wake(start);
    expect(posts).toHaveLength(Number(post));
    if (post) {
      expect(posts[0]).toMatchObject({ channel: welcomeChannel, content: 'join: FixtureMember1', allowed_mentions: { parse: [] } });
    }
    const receipt = await db.prepare('SELECT status, error_code, discord_message_id FROM announcement_deliveries WHERE guild_id=? AND subject_id=?')
      .bind(guild, member(1)).first();
    expect(receipt).toEqual({
      status: post ? 'sent' : 'failed', error_code: note, discord_message_id: post ? expect.stringMatching(/^7[0-9]{17}$/) : null,
    });
    await wake(start + 1);
    expect(posts).toHaveLength(Number(post));
    expect(unexpectedDiscordCalls).toEqual([]);
  });
  it('keeps artwork preparation pending until transport and prevents overlapping render/post attempts', async () => {
    const art={...defaultAnnouncementArtwork,width:320,height:180,layout:'left',avatar:photoDefaults};
    await db.prepare("UPDATE announcement_rules SET artwork_json=? WHERE guild_id=? AND kind='join'")
      .bind(JSON.stringify(art),guild).run();
    await frame('GUILD_MEMBER_ADD',1,1,start,{joined_at:rootTime,pending:false});
    let begin!:()=>void, release!:()=>void;
    const entering=new Promise<void>(resolve=>{begin=resolve;});
    const released=new Promise<void>(resolve=>{release=resolve;});
    let avatarRequests=0;
    const fetchArtwork:FetchLike=async(input,init)=>{
      if(new URL(String(input)).hostname==='cdn.discordapp.com'){
        avatarRequests+=1;
        begin();
        await released;
        const png='iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAAEhL4UpAAAAJUlEQVR4nBXHsQ0AAAyDMO5kzon5L1UXZICMfmjWZvjnCzPNajhpgxHR8uwzZQAAAABJRU5ErkJggg==';
        return new Response(Uint8Array.from(atob(png),char=>char.charCodeAt(0)),{headers:{'Content-Type':'image/png'}});
      }
      return fetcher(input,init);
    };
    const tick=runAnnouncementTick(env,fetchArtwork,start);
    try {
      await entering;
      expect(await db.prepare('SELECT status, attempt_count, attempted_at, error_code FROM announcement_deliveries WHERE guild_id=?').bind(guild).first())
        .toEqual({status:'pending',attempt_count:0,attempted_at:null,error_code:'ARTWORK_PREPARING'});
      await runAnnouncementTick(env,fetchArtwork,start+1);
      expect(avatarRequests).toBe(1);
      expect(posts).toHaveLength(0);
    } finally {
      release();
      await tick;
    }
    expect(posts).toHaveLength(1);
    expect((await receipts())[0]).toMatchObject({status:'sent',attempt_count:1,attempted_at:expect.any(Number)});
  });

  it.each([false,true])('does not retry artwork after an interrupted preparation (text fallback %s)',async(optedIn)=>{
    await db.prepare("UPDATE announcement_rules SET artwork_json=? WHERE guild_id=? AND kind='join'")
      .bind(JSON.stringify({...defaultAnnouncementArtwork,width:320,height:180,layout:'left',avatar:photoDefaults,
        sendWithoutArtworkOnFailure:optedIn}),guild).run();
    await frame('GUILD_MEMBER_ADD',1,1,start,{joined_at:rootTime,pending:false});
    await enqueueSubjectAnnouncements(db,guild,member(1),start);
    await db.prepare("UPDATE announcement_deliveries SET error_code='ARTWORK_PREPARING',next_attempt_at=? WHERE guild_id=?")
      .bind(start+30_000,guild).run();
    await wake(start+1);
    expect(posts).toHaveLength(0);
    await wake(start+30_000);
    const receipt=await db.prepare('SELECT status, attempt_count, error_code FROM announcement_deliveries WHERE guild_id=?').bind(guild).first();
    expect(receipt).toEqual(optedIn
      ? {status:'sent',attempt_count:1,error_code:sentWithoutAnnouncementArtworkCode}
      : {status:'failed',attempt_count:0,error_code:'ARTWORK_PREPARATION_INTERRUPTED'});
    expect(posts).toHaveLength(Number(optedIn));
    expect(unexpectedDiscordCalls).toEqual([]);
    await wake(start+30_001);
    expect(posts).toHaveLength(Number(optedIn));
  });

  it('drains work accepted while another request holds the guild send slot', async () => {
    const active = { ...env, COMMUNITY_INGEST_ROOT: intakeRoot };
    const makeJoin = (seq: number, at = start) => normalizeCommunityDispatch({
      op: 0, t: 'GUILD_MEMBER_ADD', s: seq,
      d: { guild_id: guild, user: { id: member(seq), username: 'FixtureMember' + seq },
        joined_at: new Date(at).toISOString(), pending: false },
    }, 'overlap-fixture', at)!;
    let enterSend!: () => void;
    let releaseSend!: () => void;
    const sending = new Promise<void>((resolve) => { enterSend = resolve; });
    const released = new Promise<void>((resolve) => { releaseSend = resolve; });
    let blocked = false;
    let discordReads = 0;
    const delayed: FetchLike = async (input, init) => {
      if (!init?.method || init.method === 'GET') discordReads++;
      if (!blocked && init?.method === 'POST' && String(input).endsWith('/messages')) {
        blocked = true;
        enterSend();
        await released;
      }
      return fetcher(input, init);
    };
    const first = signedIntake(makeJoin(101), active, delayed);
    try {
      await sending;
      const readsAtClaim = discordReads;
      expect(await signedIntake(makeJoin(102, start + 1), active, delayed, start + 1)).toBe(1);
      expect(discordReads).toBe(readsAtClaim);
      expect(posts).toHaveLength(0);
    } finally {
      releaseSend();
      await first;
    }
    expect(posts).toHaveLength(2);
    const deliveries = await receipts();
    expect(deliveries).toEqual([accepted('join', 101, start), { ...accepted('join', 102, start), attempted_at: expect.any(Number) }]);
    expect(Number(deliveries[1].attempted_at)).toBeGreaterThan(start);
    expect(unexpectedDiscordCalls).toEqual([]);
  });

  it('recovers only eligible timestamped announcements when a replay drains', async () => {
    const replay = (type: string, sequence: number, subject: number, fields: Record<string, unknown> = {}) =>
      frame(type, sequence, subject, start, fields, guild, 'resumed-gateway', true);
    await replay('GUILD_MEMBER_ADD', 1, 1, { joined_at: rootTime, pending: false });
    await replay('GUILD_MEMBER_UPDATE', 2, 2, { joined_at: rootTime, premium_since: rootTime });
    await replay('GUILD_MEMBER_ADD', 3, 3, { joined_at: rootTime, pending: false });
    await replay('GUILD_MEMBER_REMOVE', 4, 3);
    await replay('GUILD_BAN_ADD', 5, 4);
    await replay('GUILD_MEMBER_REMOVE', 6, 5);
    const tick = vi.fn(() => wake(start));
    const requestDispatch = createAnnouncementDispatchWake(tick);
    expect(posts).toHaveLength(0);
    await requestDispatch();
    expect(tick).toHaveBeenCalledOnce();
    expect(await receipts()).toEqual([accepted('boost', 2, start), accepted('join', 1, start)]);
    await wake(start + departureCorrelationMs);
    expect(posts).toHaveLength(2);
  });

  it('clears 11 same-slot Goodbyes on one wake without waiting for cron', async () => {
    for (let index = 1; index <= 11; index++) {
      await frame('GUILD_MEMBER_REMOVE', index, index, start);
    }
    const tick = vi.fn(() => wake(start + departureCorrelationMs));
    const requestDispatch = createAnnouncementDispatchWake(tick);
    await requestDispatch();
    expect(tick).toHaveBeenCalledTimes(2);
    expect(posts).toHaveLength(11);
    expect(await receipts()).toEqual(Array.from({ length: 11 }, (_, index) =>
      accepted('leave', index + 1, start + departureCorrelationMs)));
  });

  it('caps a wake at two batches and keeps later due deliveries for recovery', async () => {
    for (let index = 1; index <= 21; index++) {
      await frame('GUILD_MEMBER_REMOVE', index, index, start);
    }
    const tick = vi.fn(() => wake(start + departureCorrelationMs));
    const requestDispatch = createAnnouncementDispatchWake(tick);
    await requestDispatch();
    expect(tick).toHaveBeenCalledTimes(2);
    expect(posts).toHaveLength(20);
    const beforeRecovery = await receipts();
    expect(beforeRecovery.filter(row => row.status === 'sent')).toHaveLength(20);
    expect(beforeRecovery.filter(row => row.status === 'pending')).toHaveLength(1);
    await requestDispatch();
    expect(tick).toHaveBeenCalledTimes(3);
    expect(posts).toHaveLength(21);
    const afterRecovery = await receipts();
    expect(afterRecovery).toHaveLength(21);
    expect(afterRecovery.every(row => row.status === 'sent' && row.attempt_count === 1)).toBe(true);
  });

  it('makes Welcome eligible immediately or on screening, and Boost eligible only once per fresh start', async () => {
    await frame('GUILD_MEMBER_ADD', 1, 1, start, { joined_at: rootTime, pending: false });
    await wake(start);
    expect(await receipts()).toEqual([accepted('join', 1, start)]);

    await frame('GUILD_MEMBER_ADD', 2, 2, start + 10, { joined_at: rootTime, pending: true });
    await wake(start + 10);
    expect(posts).toHaveLength(1);
    await frame('GUILD_MEMBER_UPDATE', 3, 2, start + 20, { joined_at: rootTime, pending: false, premium_since: null });
    await wake(start + 20);
    expect(await receipts()).toEqual([accepted('join', 1, start), accepted('join', 2, start + 20)]);

    const boostAt = start + 30;
    const boosted = { joined_at: rootTime, premium_since: new Date(boostAt).toISOString() };
    await frame('GUILD_MEMBER_UPDATE', 4, 2, boostAt, boosted);
    await wake(boostAt);
    await frame('GUILD_MEMBER_UPDATE', 4, 2, boostAt, boosted);
    await frame('GUILD_MEMBER_UPDATE', 5, 2, boostAt + 10, boosted, guild, 'new-fixture-session');
    await frame('GUILD_MEMBER_ADD', 6, 1, boostAt + 10, { joined_at: rootTime, pending: false }, guild, 'new-fixture-session');
    await frame('GUILD_MEMBER_ADD', 7, 3, boostAt + 10, { joined_at: rootTime, pending: false }, foreignGuild);
    await wake(boostAt + 10);
    expect(await receipts()).toEqual([
      accepted('join', 1, start), accepted('join', 2, start + 20), accepted('boost', 2, boostAt),
    ]);
    expect(await db.prepare('SELECT COUNT(*) AS present FROM community_event_inbox WHERE guild_id = ?').bind(foreignGuild).first()).toEqual({ present: 0 });
    expect(posts).toEqual([
      { channel: welcomeChannel, content: 'join: FixtureMember1', allowed_mentions: { parse: [], roles: [] } },
      { channel: welcomeChannel, content: 'join: FixtureMember2', allowed_mentions: { parse: [], roles: [] } },
      { channel: welcomeChannel, content: 'boost: FixtureMember2', allowed_mentions: { parse: [], roles: [] } },
    ].map((post) => expect.objectContaining(post)));
    expect(unexpectedDiscordCalls).toEqual([]);
  });

  it('keeps Goodbye silent until the exact hold boundary and suppresses both observed Ban orders', async () => {
    await frame('GUILD_MEMBER_REMOVE', 1, 1, start);
    await frame('GUILD_MEMBER_REMOVE', 2, 2, start + 1);
    await frame('GUILD_BAN_ADD', 3, 2, start + 2);
    await wake(start + 2);
    await frame('GUILD_BAN_ADD', 4, 3, start + 3);
    await wake(start + 3);
    await frame('GUILD_MEMBER_REMOVE', 5, 3, start + 4);
    const secondDeparture = start + 15_000;
    await frame('GUILD_MEMBER_REMOVE', 6, 4, secondDeparture);
    const boundary = start + departureCorrelationMs;
    await wake(boundary - 1);
    expect(await receipts()).toEqual([accepted('ban', 2, start + 2), accepted('ban', 3, start + 3)]);
    expect(posts.map(({ channel }) => channel)).toEqual([privateChannel, privateChannel]);
    await wake(boundary);
    const secondBoundary = secondDeparture + departureCorrelationMs;
    await wake(secondBoundary - 1);
    expect(await receipts()).toEqual([accepted('ban', 2, start + 2), accepted('ban', 3, start + 3), accepted('leave', 1, boundary)]);
    await wake(secondBoundary);
    expect(await receipts()).toEqual([
      accepted('ban', 2, start + 2), accepted('ban', 3, start + 3),
      accepted('leave', 1, boundary), accepted('leave', 4, secondBoundary),
    ]);
    expect(posts.map(({ channel }) => channel)).toEqual([privateChannel, privateChannel, welcomeChannel, welcomeChannel]);
    expect(unexpectedDiscordCalls).toEqual([]);
  });

  it('records distinct destination failures without posting after Discord state changes', async () => {
    await frame('GUILD_MEMBER_ADD', 1, 1, start, { joined_at: rootTime, pending: false });
    await runAnnouncementTick(env, async (input, init) => {
      if (new URL(String(input)).pathname.endsWith('/channels')) return Response.json([]);
      return fetcher(input, init);
    }, start);

    await frame('GUILD_BAN_ADD', 2, 2, start + 1);
    await runAnnouncementTick(env, async (input, init) => {
      if (new URL(String(input)).pathname.endsWith('/channels')) {
        return Response.json([{ id: privateChannel, guild_id: guild, type: 0, permission_overwrites: [] }]);
      }
      return fetcher(input, init);
    }, start + 1);

    await frame('GUILD_MEMBER_UPDATE', 3, 3, start + 2, { joined_at: rootTime, premium_since: rootTime });
    await runAnnouncementTick(env, async (input, init) => {
      const response = await fetcher(input, init);
      if (new URL(String(input)).pathname.endsWith('/guilds/' + guild)) {
        return Response.json({ ...await response.json() as object, owner_id: '200000000000000009' });
      }
      return response;
    }, start + 2);

    expect((await db.prepare('SELECT status, error_code, discord_message_id FROM announcement_deliveries ORDER BY queued_at').all()).results)
      .toEqual(['ANNOUNCEMENT_CHANNEL_UNAVAILABLE', 'ANNOUNCEMENT_BAN_CHANNEL_NOT_PRIVATE', 'ANNOUNCEMENT_OWNER_CHANGED']
        .map(error_code => ({ status: 'failed', error_code, discord_message_id: null })));
    expect(posts).toHaveLength(0);
    expect(unexpectedDiscordCalls).toEqual([]);
  });

  it('anchors a definite Discord 429 to response receipt, even when an event wakes dispatch early', async () => {
    let elapsed = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
    let rejectedPosts = 0;
    try {
      await frame('GUILD_MEMBER_ADD', 1, 1, start, { joined_at: rootTime, pending: false });
      await runAnnouncementTick(env, async (input, init) => {
        if (init?.method !== 'POST') return fetcher(input, init);
        rejectedPosts++;
        // Model Discord replying 2.5 seconds after the tick started, and
        // asking the caller to wait one more second from that reply.
        elapsed = 2_500;
        return Response.json({ retry_after: 1 }, { status: 429, headers: { 'Retry-After': '1' } });
      }, start);
      const retry = await db.prepare('SELECT status,next_attempt_at,attempt_count FROM announcement_deliveries WHERE guild_id=?')
        .bind(guild).first();
      expect(retry).toEqual({ status: 'pending', next_attempt_at: start + 3_500, attempt_count: 1 });
      expect(await db.prepare('SELECT retry_at FROM announcement_guild_backoff WHERE guild_id=?').bind(guild).first())
        .toEqual({ retry_at: start + 3_500 });

      await frame('GUILD_MEMBER_ADD', 2, 2, start + 2_600, { joined_at: rootTime, pending: false });
      await wake(start + 2_600);
      await wake(start + 3_499);
      expect(posts).toEqual([]);
      await wake(start + 3_500);
      expect(rejectedPosts).toBe(1);
      expect(posts).toHaveLength(2);
      expect((await receipts()).map(({ status, attempt_count }) => [status, attempt_count]))
        .toEqual([['sent', 2], ['sent', 1]]);
      expect(unexpectedDiscordCalls).toEqual([]);
    } finally {
      clock.mockRestore();
    }
  });

  it('does not post when the dispatcher or applicable rule is disabled, including work already queued', async () => {
    await frame('GUILD_MEMBER_ADD', 1, 1, start, { joined_at: rootTime, pending: false });
    expect(await db.prepare('SELECT COUNT(*) AS present FROM announcement_work WHERE guild_id=?').bind(guild).first()).toEqual({ present: 1 });
    await wake(start, { ...env, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'false' });
    expect(posts).toEqual([]);
    await db.prepare("UPDATE announcement_rules SET enabled=0 WHERE guild_id=? AND kind='join'").bind(guild).run();
    await wake(start + 1);
    expect(await receipts()).toEqual([]);
    expect(posts).toEqual([]);
    expect(unexpectedDiscordCalls).toEqual([]);
  });

  it('delivers joins immediately when Discord omits pending on servers without Membership Screening', async () => {
    await frame('GUILD_MEMBER_ADD', 1, 1, start, { joined_at: rootTime });
    await wake(start);
    expect(await receipts()).toEqual([accepted('join', 1, start)]);
    expect(posts).toEqual([
      expect.objectContaining({ channel: welcomeChannel, content: 'join: FixtureMember1' }),
    ]);
  });

  it('wakes only the signed event guild and leaves other allowlisted work for periodic recovery', async () => {
    const secondChannel = '400000000000000099';
    const unlistedGuild = '100000000000000009';
    const multiEnv: Env = {
      ...env,
      COMMUNITY_GATEWAY_GUILD_ID: undefined,
      COMMUNITY_GATEWAY_GUILD_IDS: `${guild}, ${foreignGuild}`,
      COMMUNITY_INGEST_ROOT: intakeRoot,
    };
    const multiFetcher: FetchLike = async (input, init) => {
      const u = new URL(String(input));
      const api = u.pathname.replace(/^\/api\/v10/, '');
      const method = init?.method ?? 'GET';
      if (method === 'GET' && api === '/guilds/' + foreignGuild) {
        return Response.json({
          id: foreignGuild, owner_id: owner, name: 'Second guild', icon: null,
          roles: [
            { id: foreignGuild, name: '@everyone', position: 0, permissions: '1024' },
            { id: botRole, name: 'Bot role', position: 1, permissions: '8' },
          ],
        });
      }
      if (method === 'GET' && api === '/guilds/' + foreignGuild + '/members/' + bot) {
        return Response.json({ user: { id: bot, username: 'fixture-bot' }, roles: [botRole] });
      }
      if (method === 'GET' && api === '/guilds/' + foreignGuild + '/channels') {
        return Response.json([{ id: secondChannel, guild_id: foreignGuild, type: 0, permission_overwrites: [] }]);
      }
      if (method === 'POST' && api === '/channels/' + secondChannel + '/messages') {
        const body = JSON.parse(String(init?.body instanceof FormData ? init.body.get('payload_json') : init?.body)) as Omit<Post, 'channel'>;
        posts.push({ ...body, channel: secondChannel });
        return Response.json({ id: String(700000000000000100n + BigInt(posts.length)) });
      }
      return fetcher(input, init);
    };

    const foreignTemplateId = bannerInlineTemplateId(foreignGuild);
    await db.batch([
      db.prepare("INSERT INTO embed_templates (id,guild_id,name,category,message_mode,draft_payload_json,draft_sample_vars_json,created_by_user_id,updated_by_user_id,created_at,updated_at) VALUES (?,?,'Second announcements','announcement','classic','{}','{}',?,?,?,?)")
        .bind(foreignTemplateId, foreignGuild, owner, owner, rootTime, rootTime),
      db.prepare("INSERT INTO embed_template_revisions (id,guild_id,template_id,version,message_mode,payload_json,sample_vars_json,created_by_user_id,created_at) VALUES (?,?,?,1,'classic',?,?,?,?)")
        .bind('foreign-rev', foreignGuild, foreignTemplateId, JSON.stringify(bannerPlainDraft('Second {member.name}')),
          JSON.stringify({ __announcementMode: 'plain' }), owner, rootTime),
      db.prepare("INSERT INTO announcement_rules (guild_id,id,name,kind,enabled,wait_for_screening,channel_id,template_id,revision_id,published_by,published_at) VALUES (?,'announcement-join','Welcome','join',1,1,?,?,?,?,?)")
        .bind(foreignGuild, secondChannel, foreignTemplateId, 'foreign-rev', owner, start - 1),
    ]);

    const addGuildOne = normalizeCommunityDispatch({
      op: 0, t: 'GUILD_MEMBER_ADD', s: 1,
      d: { guild_id: guild, user: { id: member(1), username: 'One' }, joined_at: rootTime },
    }, 'multi-session', start)!;
    const addGuildTwo = normalizeCommunityDispatch({
      op: 0, t: 'GUILD_MEMBER_ADD', s: 2,
      d: { guild_id: foreignGuild, user: { id: member(2), username: 'Two' }, joined_at: rootTime },
    }, 'multi-session', start)!;
    const addUnlisted = normalizeCommunityDispatch({
      op: 0, t: 'GUILD_MEMBER_ADD', s: 3,
      d: { guild_id: unlistedGuild, user: { id: member(3), username: 'Three' }, joined_at: rootTime },
    }, 'multi-session', start)!;

    await db.prepare(`INSERT INTO announcement_deliveries
      (guild_id, rule_id, event_key, subject_id, channel_id, template_id, revision_id, queued_at)
      VALUES (?, 'announcement-join', 'expired-other-guild', ?, ?, ?, 'foreign-rev', ?)`)
      .bind(foreignGuild, member(8), secondChannel, foreignTemplateId, start - 86_400_000).run();
    await persistCommunityMemberEvent(multiEnv, addGuildTwo, start, true);
    await persistCommunityMemberEvent(multiEnv, addUnlisted, start, true);

    // Malformed allowlist must fail closed without dispatching or discarding events.
    const invalidEnv: Env = { ...multiEnv, COMMUNITY_GATEWAY_GUILD_IDS: `${guild},not-a-snowflake` };
    expect(await runAnnouncementTick(invalidEnv, multiFetcher, start)).toBe(false);
    expect(posts).toHaveLength(0);

    const otherWork = await db.prepare('SELECT due_at FROM announcement_work WHERE guild_id = ?').bind(foreignGuild).first();
    expect(otherWork).toEqual({ due_at: start });
    expect(await signedIntake(addGuildOne, multiEnv, multiFetcher)).toBe(1);
    expect(posts).toEqual([expect.objectContaining({ channel: welcomeChannel, content: 'join: One' })]);
    expect(await db.prepare('SELECT due_at FROM announcement_work WHERE guild_id = ?').bind(foreignGuild).first())
      .toEqual(otherWork);
    const otherReceipts = async () => (await db.prepare(
      'SELECT subject_id, status FROM announcement_deliveries WHERE guild_id = ? ORDER BY subject_id',
    ).bind(foreignGuild).all()).results;
    expect(await otherReceipts()).toEqual([{ subject_id: member(8), status: 'pending' }]);
    expect(await signedIntake(addGuildOne, multiEnv, multiFetcher)).toBe(0);

    await runAnnouncementTick(multiEnv, multiFetcher, start);
    expect(posts).toEqual([
      expect.objectContaining({ channel: welcomeChannel, content: 'join: One' }),
      expect.objectContaining({ channel: secondChannel, content: 'Second Two' }),
    ]);
    expect(await otherReceipts()).toEqual([
      { subject_id: member(2), status: 'sent' },
      { subject_id: member(8), status: 'cancelled' },
    ]);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM community_event_inbox WHERE guild_id = ?').bind(unlistedGuild).first())
      .toEqual({ count: 0 });
  });

  it('does not wake signed intake for disabled, deferred or globally paused announcements', async () => {
    const signedEnv = { ...env, COMMUNITY_INGEST_ROOT: intakeRoot };
    const makeEvent = (type: string, subject: number) => normalizeCommunityDispatch({
      op: 0, t: type, s: subject,
      d: { guild_id: guild, user: { id: member(subject) }, joined_at: rootTime },
    }, 'signed-fixture', start)!;

    await db.prepare("UPDATE announcement_rules SET enabled = 0 WHERE guild_id = ? AND kind = 'join'").bind(guild).run();
    expect(await signedIntake(makeEvent('GUILD_MEMBER_ADD', 1), signedEnv)).toBe(0);
    expect(await signedIntake(makeEvent('GUILD_MEMBER_REMOVE', 2), signedEnv)).toBe(0);
    expect(await signedIntake(makeEvent('GUILD_BAN_ADD', 3), {
      ...signedEnv, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'false',
    })).toBe(0);
    expect(posts).toEqual([]);
    expect((await db.prepare('SELECT subject_id, due_at FROM announcement_work WHERE guild_id = ? ORDER BY subject_id')
      .bind(guild).all()).results).toEqual([
      { subject_id: member(2), due_at: start + departureCorrelationMs },
      { subject_id: member(3), due_at: start },
    ]);
  });

  it('records explicit failure codes instead of silent expiration when bot is absent or lacks Administrator', async () => {
    await frame('GUILD_MEMBER_ADD', 1, 1, start, { joined_at: rootTime, pending: false });
    await runAnnouncementTick(env, async (input, init) => {
      const api = new URL(String(input)).pathname;
      if (api.endsWith('/guilds/' + guild)) return new Response(null, { status: 404 });
      return fetcher(input, init);
    }, start);
    expect(await db.prepare('SELECT status, error_code FROM announcement_deliveries WHERE guild_id = ? AND subject_id = ?')
      .bind(guild, member(1)).first()).toEqual({ status: 'failed', error_code: 'ANNOUNCEMENT_BOT_NOT_INSTALLED' });

    await frame('GUILD_MEMBER_ADD', 2, 2, start + 1, { joined_at: rootTime, pending: false });
    await runAnnouncementTick(env, async (input, init) => {
      const api = new URL(String(input)).pathname;
      if (api.endsWith('/guilds/' + guild)) {
        return Response.json({
          id: guild, owner_id: owner, name: 'Fixture guild', icon: null,
          roles: [
            { id: guild, name: '@everyone', position: 0, permissions: '1024' },
            { id: botRole, name: 'Fixture bot role', position: 1, permissions: '2048' },
          ],
        });
      }
      return fetcher(input, init);
    }, start + 1);
    expect(await db.prepare('SELECT status, error_code FROM announcement_deliveries WHERE guild_id = ? AND subject_id = ?')
      .bind(guild, member(2)).first()).toEqual({ status: 'failed', error_code: 'ANNOUNCEMENT_ADMIN_REQUIRED' });
  });

  it('keeps DM delivery off by default and delivers Welcome DMs cleanly with graceful closed-DM handling', async () => {
    const dmChannel = '400000000000000777';
    await db.prepare("UPDATE announcement_rules SET dm_enabled = 1 WHERE guild_id = ? AND kind = 'join'").bind(guild).run();

    const dmFetcher: FetchLike = async (input, init) => {
      const u = new URL(String(input));
      const api = u.pathname.replace(/^\/api\/v10/, '');
      const method = init?.method ?? 'GET';
      if (method === 'POST' && api === '/users/@me/channels') {
        const body = JSON.parse(String(init?.body)) as { recipient_id?: string };
        if (body.recipient_id === member(2)) return Response.json({ code: 50007 }, { status: 403 });
        return Response.json({ id: dmChannel });
      }
      if (method === 'POST' && api === '/channels/' + dmChannel + '/messages') {
        const body = JSON.parse(String(init?.body instanceof FormData ? init.body.get('payload_json') : init?.body)) as Omit<Post, 'channel'>;
        posts.push({ ...body, channel: dmChannel });
        return Response.json({ id: String(700000000000000200n + BigInt(posts.length)) });
      }
      return fetcher(input, init);
    };

    await frame('GUILD_MEMBER_ADD', 1, 1, start, { joined_at: rootTime, pending: false });
    await frame('GUILD_MEMBER_ADD', 2, 2, start + 1, { joined_at: rootTime, pending: false });
    await runAnnouncementTick(env, dmFetcher, start + 1);

    expect(posts.map((p) => p.channel)).toEqual([welcomeChannel, dmChannel, welcomeChannel]);
    const dmRows = (await db.prepare("SELECT subject_id, status, error_code FROM announcement_deliveries WHERE guild_id = ? AND channel_id = 'dm' ORDER BY subject_id")
      .bind(guild).all()).results;
    expect(dmRows).toEqual([
      { subject_id: member(1), status: 'sent', error_code: null },
      { subject_id: member(2), status: 'failed', error_code: 'ANNOUNCEMENT_DM_CLOSED' },
    ]);
  });

  it('filters announcement_work by event kind, caches per-batch guild counts, stays idle with zero Discord calls, and avoids ambiguous double posts', async () => {
    // Disable leave, boost, and ban so only Welcome is enabled.
    await db.prepare("UPDATE announcement_rules SET enabled = 0 WHERE guild_id = ? AND id != 'announcement-join'")
      .bind(guild).run();

    // Idle tick with empty queues triggers zero Discord calls.
    let discordCalls = 0;
    const countingFetcher: FetchLike = async (input, init) => {
      discordCalls += 1;
      return fetcher(input, init);
    };
    await runAnnouncementTick(env, countingFetcher, start);
    expect(discordCalls).toBe(0);

    // An incoming member_leave must NOT create announcement_work when only Welcome is enabled.
    await frame('GUILD_MEMBER_REMOVE', 1, 9, start);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM announcement_work WHERE guild_id = ?')
      .bind(guild).first('count')).toBe(0);

    // Point Welcome template to {server.members} and enqueue 4 joins in one burst.
    await db.prepare('UPDATE embed_template_revisions SET payload_json = ? WHERE guild_id = ?')
      .bind(JSON.stringify(bannerPlainDraft('Welcome #{server.members}: {member.name}')), guild).run();
    for (let index = 1; index <= 4; index++) {
      await frame('GUILD_MEMBER_ADD', index + 1, index, start + index, { joined_at: rootTime, pending: false });
    }

    let withCountsCalls = 0;
    const burstFetcher: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.endsWith(`/guilds/${guild}?with_counts=true`)) {
        withCountsCalls += 1;
        return Response.json({ approximate_member_count: 142, premium_subscription_count: 7 });
      }
      return fetcher(input, init);
    };
    await runAnnouncementTick(env, burstFetcher, start + 5);
    expect(withCountsCalls).toBe(1);
    expect(posts.map((p) => p.content)).toEqual([
      'Welcome #142: FixtureMember1',
      'Welcome #142: FixtureMember2',
      'Welcome #142: FixtureMember3',
      'Welcome #142: FixtureMember4',
    ]);

    // Ambiguous outcome (socket/network failure on send) must never double-post on retry/tick.
    await frame('GUILD_MEMBER_ADD', 10, 10, start + 10, { joined_at: rootTime, pending: false });
    let ambiguousPosts = 0;
    await runAnnouncementTick(env, async (input, init) => {
      const u = new URL(String(input));
      if (init?.method === 'POST' && u.pathname.endsWith('/messages')) {
        ambiguousPosts += 1;
        throw new Error('upstream connection reset after partial write');
      }
      return fetcher(input, init);
    }, start + 10);
    await runAnnouncementTick(env, countingFetcher, start + 11);
    expect(ambiguousPosts).toBe(1);
    expect(discordCalls).toBe(0);
    expect(await db.prepare('SELECT status FROM announcement_deliveries WHERE guild_id = ? AND subject_id = ?')
      .bind(guild, member(10)).first()).toEqual({ status: 'ambiguous' });

    // Verify D1 query plans for hot tick queries use indexes instead of full scans.
    const workPlan = await db.prepare(`EXPLAIN QUERY PLAN SELECT w.guild_id, w.event_key, w.subject_id
      FROM announcement_work w JOIN community_event_intake i ON i.guild_id = w.guild_id AND i.enabled = 1
      WHERE w.due_at <= ? AND w.guild_id IN (?) ORDER BY w.due_at LIMIT 20`).bind(start + 11, guild).all();
    const pendingPlan = await db.prepare(`EXPLAIN QUERY PLAN SELECT d.guild_id FROM announcement_deliveries d
      JOIN community_event_intake i ON i.guild_id = d.guild_id AND i.enabled = 1
      JOIN announcement_rules r ON r.guild_id = d.guild_id AND r.id = d.rule_id AND r.enabled = 1 AND r.id = 'announcement-' || r.kind
      WHERE d.status = 'pending' AND d.next_attempt_at <= ? AND d.queued_at >= ? AND d.guild_id IN (?)
      AND NOT EXISTS (SELECT 1 FROM announcement_guild_backoff b WHERE b.guild_id = d.guild_id AND b.retry_at > ?)
      GROUP BY d.guild_id ORDER BY MIN(d.queued_at) LIMIT 3`)
      .bind(start + 11, start - 300_000, guild, start + 11).all();
    const wakeDuePlan = await db.prepare(`EXPLAIN QUERY PLAN SELECT (
      EXISTS (SELECT 1 FROM announcement_work w JOIN community_event_intake i ON i.guild_id = w.guild_id AND i.enabled = 1 WHERE w.guild_id = ? AND w.due_at <= ? LIMIT 1)
      OR EXISTS (
        SELECT 1 FROM announcement_deliveries d
        JOIN community_event_intake i ON i.guild_id = d.guild_id AND i.enabled = 1
        JOIN announcement_rules r ON r.guild_id = d.guild_id AND r.id = d.rule_id AND r.enabled = 1 AND r.id = 'announcement-' || r.kind
        WHERE d.guild_id = ? AND d.status = 'pending' AND d.next_attempt_at <= ? AND d.queued_at >= ?
          AND NOT EXISTS (SELECT 1 FROM announcement_guild_backoff b WHERE b.guild_id = d.guild_id AND b.retry_at > ?)
          AND NOT EXISTS (SELECT 1 FROM announcement_deliveries s WHERE s.guild_id = d.guild_id AND s.status = 'sending')
        LIMIT 1
      )
    ) AS due`).bind(guild, start + 11, guild, start + 11, start - 300_000, start + 11).all();
    const explainText = JSON.stringify([workPlan.results, pendingPlan.results, wakeDuePlan.results]);
    expect(explainText).toContain('USING');
    expect(explainText).not.toContain('SCAN w');
    expect(explainText).not.toContain('SCAN d');
  });

  it('delivers delayed Goodbye and ban-suppressed wakes via signed announcement_wake without cron or Discord churn', async () => {
    const active = { ...env, COMMUNITY_INGEST_ROOT: intakeRoot };
    const signedWake = async (at: number, targetGuild = guild, rootSecret = intakeRoot, dispatcher = fetcher, observedAt = at) => {
      const key = await deriveCommunityGuildKey(rootSecret, targetGuild);
      const signed = await signCommunityEvent({ version: 1, type: 'announcement_wake', guildId: targetGuild, observedAt }, key, at);
      const pending: Promise<unknown>[] = [];
      const response = await handleCommunityIngest(new Request('https://fixture.example/api/internal/community/events', {
        method: 'POST', ...signed,
      }), active, at, { fetcher: dispatcher, waitUntil: (promise) => pending.push(promise) });
      await Promise.all(pending);
      return { status: response.status, scheduled: pending.length };
    };

    // Unrecognized signature must be rejected before any D1/Discord side effects.
    expect((await signedWake(start, guild, 'wrong-root-secret-that-must-fail-32-chars')).status).toBe(401);

    // Idle wake with no due work skips waitUntil dispatch and makes zero Discord calls.
    let discordCalls = 0;
    const countingFetcher: FetchLike = async (input, init) => {
      discordCalls += 1;
      return fetcher(input, init);
    };
    expect(await signedWake(start, guild, intakeRoot, countingFetcher)).toEqual({ status: 204, scheduled: 0 });
    expect(discordCalls).toBe(0);
    // A fresh valid signature must not make an old wake eligible.
    expect(await signedWake(start, guild, intakeRoot, countingFetcher, start - 86_400_000))
      .toEqual({ status: 400, scheduled: 0 });
    expect(discordCalls).toBe(0);

    // Ordinary leave waits out the 30s departure correlation hold, then fires on signed announcement_wake.
    const leaveAt = start + 1_000;
    const leaveEvent = normalizeCommunityDispatch({
      op: 0, t: 'GUILD_MEMBER_REMOVE', s: 1,
      d: { guild_id: guild, user: { id: member(1), username: 'FixtureMember1' } },
    }, 'wake-fixture', leaveAt);
    expect(leaveEvent).toBeTruthy();
    await persistCommunityMemberEvent(active, leaveEvent!, leaveAt);
    expect(await signedWake(leaveAt + 5_000, guild, intakeRoot, countingFetcher)).toEqual({ status: 204, scheduled: 0 });
    expect(discordCalls).toBe(0);

    const dueAt = leaveAt + departureCorrelationMs;
    expect(await signedWake(dueAt, guild, intakeRoot, countingFetcher)).toEqual({ status: 204, scheduled: 1 });
    expect(posts.map(p => p.content)).toEqual(['leave: FixtureMember1']);
    const afterLeave = discordCalls;

    // Duplicate wake produces zero extra Discord traffic.
    expect(await signedWake(dueAt + 1_000, guild, intakeRoot, countingFetcher)).toEqual({ status: 204, scheduled: 0 });
    expect(discordCalls).toBe(afterLeave);

    // Both leave->ban and ban->leave suppress Goodbye while delivering Ban exactly once.
    posts.length = 0;
    const leaveThenBanAt = dueAt + 2_000;
    await persistCommunityMemberEvent(active, normalizeCommunityDispatch({
      op: 0, t: 'GUILD_MEMBER_REMOVE', s: 2,
      d: { guild_id: guild, user: { id: member(2), username: 'FixtureMember2' } },
    }, 'wake-fixture', leaveThenBanAt)!, leaveThenBanAt);
    const banKey = await deriveCommunityGuildKey(intakeRoot, guild);
    const signedBan = await signCommunityEvent(normalizeCommunityDispatch({
      op: 0, t: 'GUILD_BAN_ADD', s: 3,
      d: { guild_id: guild, user: { id: member(2), username: 'FixtureMember2' } },
    }, 'wake-fixture', leaveThenBanAt + 500)!, banKey, leaveThenBanAt + 500);
    const banPending: Promise<unknown>[] = [];
    expect((await handleCommunityIngest(new Request('https://fixture.example/api/internal/community/events', {
      method: 'POST', ...signedBan,
    }), active, leaveThenBanAt + 500, { fetcher: countingFetcher, waitUntil: p => banPending.push(p) })).status).toBe(204);
    await Promise.all(banPending);

    // Reversed order (ban first, leave later) also suppresses Goodbye.
    const banThenLeaveAt = leaveThenBanAt + 10_000;
    const signedBan3 = await signCommunityEvent(normalizeCommunityDispatch({
      op: 0, t: 'GUILD_BAN_ADD', s: 4,
      d: { guild_id: guild, user: { id: member(3), username: 'FixtureMember3' } },
    }, 'wake-fixture', banThenLeaveAt)!, banKey, banThenLeaveAt);
    const ban3Pending: Promise<unknown>[] = [];
    await handleCommunityIngest(new Request('https://fixture.example/api/internal/community/events', {
      method: 'POST', ...signedBan3,
    }), active, banThenLeaveAt, { fetcher: countingFetcher, waitUntil: p => ban3Pending.push(p) });
    await Promise.all(ban3Pending);
    await persistCommunityMemberEvent(active, normalizeCommunityDispatch({
      op: 0, t: 'GUILD_MEMBER_REMOVE', s: 5,
      d: { guild_id: guild, user: { id: member(3), username: 'FixtureMember3' } },
    }, 'wake-fixture', banThenLeaveAt + 500)!, banThenLeaveAt + 500);

    // Fire wake past both departure holds; neither Goodbye may post.
    await signedWake(banThenLeaveAt + departureCorrelationMs + 1_000, guild, intakeRoot, countingFetcher);
    expect(posts.map(p => p.content)).toEqual(['ban: FixtureMember2', 'ban: FixtureMember3']);
  });


  it('delivers Goodbye then Welcome through the signed host transport to separate configured channels exactly once', async () => {
    const active = { ...env, COMMUNITY_INGEST_ROOT: intakeRoot };
    await db.prepare("UPDATE announcement_rules SET channel_id=? WHERE guild_id=? AND kind='leave'")
      .bind(privateChannel, guild).run();

    const endpoint = 'https://fixture.example/api/internal/community/events';
    const key = await deriveCommunityGuildKey(intakeRoot, guild);
    const inbound: Array<{ status: number; scheduled: number; at: number }> = [];
    let discordCalls = 0;
    let at = start;
    const clock = () => at;
    const controller = new AbortController();
    const signedTransport = createCommunityIntakeDelivery(endpoint, new Map([[guild, key]]), async (input, init) => {
      expect(input).toBe(endpoint);
      expect(init?.method).toBe('POST');
      expect(init?.redirect).toBe('error');
      const pending: Promise<unknown>[] = [];
      const receivedAt = clock();
      const response = await handleCommunityIngest(new Request(input, init), active, receivedAt, {
        fetcher: (url, request) => { discordCalls++; return fetcher(url, request); },
        waitUntil: task => pending.push(task),
      });
      inbound.push({ status: response.status, scheduled: pending.length, at: receivedAt });
      await Promise.all(pending);
      return response;
    }, clock);
    const requestedWakeTimes: number[] = [];
    const coordinator = createHostAnnouncementCoordinator([guild], (wake, signal) => {
      requestedWakeTimes.push(wake.observedAt);
      return signedTransport(wake, signal);
    }, controller.signal, clock);
    const signedHostMemberEvent = async (event: CommunityEvent) => {
      await signedTransport(event, controller.signal);
      coordinator.observeEvent(event);
    };
    const event = (type: string, sequence: number, subject: number, fields: Record<string, unknown> = {}) => {
      const result = normalizeCommunityDispatch({
        op: 0, t: type, s: sequence,
        d: { guild_id: guild, user: { id: member(subject), username: 'FixtureMember' + subject }, ...fields },
      }, 'host-release-proof', clock());
      if (!result) throw new Error('Invalid fixture dispatch ' + type);
      return result;
    };

    try {
      const leave = event('GUILD_MEMBER_REMOVE', 1, 71);
      // Deliver before the scheduler is installed so the D1 fixture stays on real I/O timers.
      await signedTransport(leave, controller.signal);
      expect(inbound).toEqual([{ status: 204, scheduled: 0, at: start }]);
      expect(posts).toEqual([]);
      expect(discordCalls).toBe(0);

      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      vi.setSystemTime(start);
      coordinator.observeEvent(leave); // same accepted-event callback as the host
      vi.advanceTimersByTime(departureCorrelationMs - 1);
      // Flush the coordinator's own queue before checking for a too-early wake.
      await Promise.resolve();
      expect(requestedWakeTimes).toEqual([]);
      expect(inbound).toHaveLength(1);
      vi.advanceTimersByTime(101);
      at = Date.now();
      vi.useRealTimers();
      await coordinator.drainWakes();
      expect(requestedWakeTimes).toEqual([start + departureCorrelationMs + 100]);

      expect(inbound).toEqual([
        { status: 204, scheduled: 0, at: start },
        { status: 204, scheduled: 1, at: start + departureCorrelationMs + 100 },
      ]);
      expect(posts.map(({ channel, content }) => ({ channel, content })))
        .toEqual([{ channel: privateChannel, content: 'leave: FixtureMember71' }]);

      const afterGoodbye = discordCalls;
      await signedTransport({ version: 1, type: 'announcement_wake', guildId: guild, observedAt: at }, controller.signal);
      expect(inbound.at(-1)).toMatchObject({ status: 204, scheduled: 0 });
      expect(discordCalls).toBe(afterGoodbye);

      at += 1_000;
      const join = event('GUILD_MEMBER_ADD', 2, 72, { pending: false, joined_at: new Date(at).toISOString() });
      await signedHostMemberEvent(join);
      expect(inbound.at(-1)).toEqual({ status: 204, scheduled: 1, at });
      expect(posts.map(({ channel, content }) => ({ channel, content }))).toEqual([
        { channel: privateChannel, content: 'leave: FixtureMember71' },
        { channel: welcomeChannel, content: 'join: FixtureMember72' },
      ]);
      await signedTransport(join, controller.signal);
      expect(posts).toHaveLength(2);
      expect(await receipts()).toEqual([
        { ...accepted('leave', 71, start + departureCorrelationMs + 100), discord_message_id: '700000000000000001' },
        { ...accepted('join', 72, at), discord_message_id: '700000000000000002' },
      ]);
      expect(unexpectedDiscordCalls).toEqual([]);
    } finally {
      controller.abort();
      vi.useRealTimers();
      await coordinator.drainWakes();
    }
  });
});
