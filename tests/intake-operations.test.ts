import fs from 'node:fs';
import path from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { communityAnnouncementCron, createWorkerHandler } from '../worker/index';
import { deriveCommunityGuildKey, signCommunityEvent } from '../shared/community-ingest-auth';
import type { CommunityEvent } from '../shared/community-events';
import type { Env } from '../worker/types';
import type { FetchLike } from '../worker/lib/discord-api';
import { ensureStarterTemplatesForGuild } from '../worker/lib/embeds-store';

const guildId = '100000000000000001';
const channelId = '100000000000009901';
const botClientId = '111111111111111111';
const rootKey = 'synthetic-bridge-key-for-local-fixtures-only';
const ownerId = '500000000000000001';

describe('intake operation counts and delivery gating measurements', () => {
  let mf: Miniflare;
  let db: D1Database;
  let env: Env;
  let nowMs: number;
  let channelMessagePostCount: number;
  let discordCallCount: number;

  const mockDiscordFetcher: FetchLike = async (input, init) => {
    discordCallCount++;
    const url = new URL(String(input));
    const api = url.pathname.replace(/^\/api\/v10/, '');
    const method = init?.method ?? 'GET';

    if (method === 'GET' && api === '/guilds/' + guildId) {
      return Response.json({
        id: guildId,
        name: 'Test Guild',
        owner_id: ownerId,
        roles: [{ id: guildId, name: '@everyone', permissions: '0' }],
      });
    }
    if (method === 'GET' && api === '/guilds/' + guildId + '/members/' + botClientId) {
      return Response.json({
        user: { id: botClientId, username: 'IntendantBot' },
        roles: [],
        permissions: '8', // Administrator
      });
    }
    if (method === 'GET' && api === '/guilds/' + guildId + '/channels') {
      return Response.json([
        { id: channelId, guild_id: guildId, type: 0, permission_overwrites: [] },
      ]);
    }
    if (method === 'POST' && api === '/channels/' + channelId + '/messages') {
      channelMessagePostCount++;
      return Response.json({ id: '990000000000000001', channel_id: channelId });
    }
    // 404 for other paths; no /users/@me/guilds on this path
    return new Response(null, { status: 404 });
  };

  beforeAll(async () => {
    const keyPair = (await crypto.subtle.generateKey(
      { name: 'Ed25519' },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;

    const rawPub = new Uint8Array(
      (await crypto.subtle.exportKey('raw', keyPair.publicKey)) as ArrayBuffer,
    );
    const publicKeyHex = Array.from(rawPub, (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');

    mf = new Miniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'test-db-id' },
    });
    db = (await mf.getD1Database('DB')) as unknown as D1Database;

    const migrationsDir = path.resolve(import.meta.dirname, '../migrations');
    const migrationFiles = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of migrationFiles) {
      const migrationSql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
      const cleanedSql = migrationSql
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n');
      const statements = cleanedSql
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const stmt of statements) {
        await db.prepare(stmt).run();
      }
    }

    env = {
      DB: db,
      DISCORD_CLIENT_ID: botClientId,
      DISCORD_CLIENT_SECRET: 'client-secret',
      DISCORD_PUBLIC_KEY: publicKeyHex,
      DISCORD_BOT_TOKEN: 'bot-token',
      DISCORD_REDIRECT_URI: 'https://staging.example.workers.dev/api/auth/callback',
      APP_ORIGIN: 'https://staging.example.workers.dev',
      SESSION_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      COMMUNITY_INGEST_ROOT: rootKey,
      COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true',
    };
  });

  afterAll(async () => {
    await mf.dispose();
  });

  beforeEach(async () => {
    nowMs = Date.now();
    channelMessagePostCount = 0;
    discordCallCount = 0;

    await db.batch([
      db.prepare('DELETE FROM announcement_deliveries'),
      db.prepare('DELETE FROM announcement_work'),
      db.prepare('DELETE FROM announcement_rules'),
      db.prepare('DELETE FROM community_event_inbox'),
      db.prepare('DELETE FROM community_event_intake'),
      db.prepare('DELETE FROM guilds'),
    ]);
  });

  async function postEvent(event: CommunityEvent, eventEnv = env) {
    const key = await deriveCommunityGuildKey(rootKey, event.guildId);
    const signed = await signCommunityEvent(event, key, nowMs);
    const handler = createWorkerHandler({ fetcher: mockDiscordFetcher, nowMs });
    const response = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/internal/community/events', {
        method: 'POST',
        headers: signed.headers,
        body: signed.body,
      }),
      eventEnv,
    );
    return response;
  }

  async function runScheduledTick() {
    const handler = createWorkerHandler({ fetcher: mockDiscordFetcher, nowMs });
    await handler.scheduled({ cron: communityAnnouncementCron }, env);
  }

  it('measures idle intake (guild without enabled rules): 0 announcement work, 0 Discord calls', async () => {
    const time = new Date(nowMs).toISOString();
    await db.prepare('INSERT INTO guilds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .bind(guildId, 'Idle Guild', time, time).run();
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)')
      .bind(guildId).run();
    // Note: No announcement rules enabled.

    const event: CommunityEvent = {
      version: 1,
      guildId,
      kind: 'member_join',
      subjectId: '222222222222222222',
      observedAt: nowMs - 1000,
      sessionId: 'idle-session',
      sequence: 1,
      member: {
        displayName: 'IdleMember',
        bot: false,
        pending: false,
        joinedAt: new Date(nowMs - 1000).toISOString(),
        premiumSince: null,
        boostKnown: true,
      },
    };

    const resp = await postEvent(event);
    expect(resp.status).toBe(204);

    const inboxCount = await db.prepare('SELECT COUNT(*) AS c FROM community_event_inbox').first('c');
    const workCount = await db.prepare('SELECT COUNT(*) AS c FROM announcement_work').first('c');
    expect(inboxCount).toBe(1);
    expect(workCount).toBe(0);
    expect(discordCallCount).toBe(0);
    expect(channelMessagePostCount).toBe(0);
  });

  it('measures duplicate intake: exact same join event ingested twice -> 1 inbox row, 1 work row', async () => {
    const time = new Date(nowMs).toISOString();
    await db.prepare('INSERT INTO guilds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .bind(guildId, 'Duplicate Guild', time, time).run();
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)')
      .bind(guildId).run();

    // Seed valid starter templates and rules (proven pattern from gateway test)
    await ensureStarterTemplatesForGuild(db, { guildId, guildName: 'Duplicate Guild', iconHash: null, actorUserId: 'fixture' });
    const revision = (await db.prepare('SELECT id, template_id FROM embed_template_revisions WHERE guild_id = ? LIMIT 1')
      .bind(guildId).first<{ id: string; template_id: string }>())!;
    await db.prepare('UPDATE embed_template_revisions SET payload_json = ? WHERE id = ?')
      .bind(JSON.stringify({ content: 'Welcome {{member.name}}', embeds: [], linkButtons: [], attachments: [], componentsV2: [] }), revision.id).run();

    await db.prepare(`INSERT INTO announcement_rules
      (guild_id, id, name, kind, enabled, wait_for_screening, channel_id, template_id, revision_id, published_by, published_at)
      VALUES (?, 'announcement-join', 'Welcome', 'join', 1, 0, ?, ?, ?, ?, ?)`)
      .bind(guildId, channelId, revision.template_id, revision.id, ownerId, nowMs - 10000).run();

    const joinedAtStr = new Date(nowMs - 5000).toISOString();
    const event: CommunityEvent = {
      version: 1,
      guildId,
      kind: 'member_join',
      subjectId: '333333333333333333',
      observedAt: nowMs - 2000,
      sessionId: 'dup-session',
      sequence: 1,
      member: {
        displayName: 'DupMember',
        bot: false,
        pending: false,
        joinedAt: joinedAtStr,
        premiumSince: null,
        boostKnown: true,
      },
    };

    const resp1 = await postEvent(event);
    const resp2 = await postEvent(event);
    expect(resp1.status).toBe(204);
    expect(resp2.status).toBe(204);

    const inboxCount = await db.prepare('SELECT COUNT(*) AS c FROM community_event_inbox').first('c');
    const workCount = await db.prepare('SELECT COUNT(*) AS c FROM announcement_work').first('c');
    expect(inboxCount).toBe(1);  // deduped by event_key (ON CONFLICT DO NOTHING)
    expect(workCount).toBe(1);   // single work enqueue
  });

  it('measures eligible Welcome and Goodbye intake: zero delivery without scheduled tick, successful delivery after tick', async () => {
    const time = new Date(nowMs).toISOString();
    await db.prepare('INSERT INTO guilds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .bind(guildId, 'Eligible Guild', time, time).run();
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)')
      .bind(guildId).run();

    // Seed valid starter templates and rules (proven pattern from gateway test)
    await ensureStarterTemplatesForGuild(db, { guildId, guildName: 'Eligible Guild', iconHash: null, actorUserId: 'fixture' });
    const revision = (await db.prepare('SELECT id, template_id FROM embed_template_revisions WHERE guild_id = ? LIMIT 1')
      .bind(guildId).first<{ id: string; template_id: string }>())!;
    await db.prepare('UPDATE embed_template_revisions SET payload_json = ? WHERE id = ?')
      .bind(JSON.stringify({ content: 'Welcome {{member.name}}', embeds: [], linkButtons: [], attachments: [], componentsV2: [] }), revision.id).run();

    await db.prepare(`INSERT INTO announcement_rules
      (guild_id, id, name, kind, enabled, wait_for_screening, channel_id, template_id, revision_id, published_by, published_at)
      VALUES (?, 'announcement-join', 'Welcome', 'join', 1, 0, ?, ?, ?, ?, ?)`)
      .bind(guildId, channelId, revision.template_id, revision.id, ownerId, nowMs - 120_000).run();

    await db.prepare(`INSERT INTO announcement_rules
      (guild_id, id, name, kind, enabled, wait_for_screening, channel_id, template_id, revision_id, published_by, published_at)
      VALUES (?, 'announcement-leave', 'Goodbye', 'leave', 1, 0, ?, ?, ?, ?, ?)`)
      .bind(guildId, channelId, revision.template_id, revision.id, ownerId, nowMs - 120_000).run();

    const joinEvent: CommunityEvent = {
      version: 1,
      guildId,
      kind: 'member_join',
      subjectId: '444444444444444444',
      observedAt: nowMs - 1000,
      sessionId: 'join-session',
      sequence: 1,
      member: {
        displayName: 'JoinMember',
        bot: false,
        pending: false,
        joinedAt: new Date(nowMs - 1000).toISOString(),
        premiumSince: null,
        boostKnown: true,
      },
    };

    const leaveEvent: CommunityEvent = {
      version: 1,
      guildId,
      kind: 'member_leave',
      subjectId: '555555555555555555',
      observedAt: nowMs - 60_000, // 60s ago satisfies 30s departure hold and 5-min freshness
      sessionId: 'leave-session',
      sequence: 1,
      member: null,
    };

    // Post both events via intake
    const respJoin = await postEvent(joinEvent);
    const respLeave = await postEvent(leaveEvent);
    expect(respJoin.status).toBe(204);
    expect(respLeave.status).toBe(204);

    // CRITICAL PROOF: Intake alone does NOT issue Discord writes (blocker / delivery mechanism check)
    expect(channelMessagePostCount).toBe(0);

    // Now trigger scheduled tick
    await runScheduledTick();

    // After scheduled tick, announcements should be delivered
    expect(channelMessagePostCount).toBeGreaterThanOrEqual(1);

    const deliveryResults = await db.prepare('SELECT rule_id, status FROM announcement_deliveries WHERE guild_id = ? ORDER BY rule_id')
      .bind(guildId).all();
    expect(deliveryResults.results).toEqual([
      { rule_id: 'announcement-join', status: 'sent' },
      { rule_id: 'announcement-leave', status: 'sent' },
    ]);
  });
});