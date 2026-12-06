import { readdir, readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { deriveCommunityGuildKey, signCommunityEvent } from '../shared/community-ingest-auth';
import { consumeGatewayDispatch } from '../shared/community-gateway';
import { normalizeReactionRoleDispatch, reactionEmojiKey, type ReactionRoleEvent } from '../shared/reaction-role-events';
import type { FetchLike } from '../worker/lib/discord-api';
import { runReactionRoleTick } from '../worker/lib/reaction-role-tick';
import { handleCommunityIngest } from '../worker/routes/community-ingest';
import type { Env } from '../worker/types';

const guild = '190000000000000001', channel = '190000000000000002', message = '190000000000000003';
const member = '280000000000000001', owner = '280000000000000002', bot = '280000000000000003';
const role = '280000000000000004', botRole = '280000000000000005', custom = '280000000000000006';
const now = 1_800_000_000_000;
const root = 'synthetic-reactor-key-used-only-in-tests';
const regularEmoji = { id: null, name: '⚙️' };
const customEmoji = { id: custom, name: 'tester' };
const frame = (t: string, s: number, extra: Record<string, unknown> = {}) => ({
  op: 0, t, s, d: { guild_id: guild, channel_id: channel, message_id: message, user_id: member, emoji: regularEmoji, ...extra },
});
const normalize = (event: unknown) => normalizeReactionRoleDispatch(event, 'fixture', now);

it('normalizes unicode and custom emojis and separates unordered bulk removals from member events', () => {
  expect(reactionEmojiKey('⚙️')).toBe('unicode:⚙');
  expect(reactionEmojiKey('<a:tester:' + custom + '>')).toBe('custom:' + custom);
  expect(reactionEmojiKey('a*')).toBeNull();
  expect(normalize(frame('MESSAGE_REACTION_ADD', 2, { emoji: customEmoji }))).toMatchObject({ memberId: member, emojiKey: 'custom:' + custom });
  expect(normalize(frame('MESSAGE_REACTION_ADD', 2, { guild_id: undefined }))).toBeNull();
  expect(normalize(frame('MESSAGE_REACTION_ADD', 2, { burst: true }))).toBeNull();
  expect(normalize(frame('MESSAGE_REACTION_ADD', 2, { member: { user: { bot: true } } }))).toBeNull();
  expect(normalize(frame('MESSAGE_REACTION_REMOVE_ALL', 3, { user_id: undefined, emoji: undefined }))).toMatchObject({ kind: 'clear', memberId: null, emojiKey: null });
  expect(normalize(frame('MESSAGE_REACTION_REMOVE_EMOJI', 4, { user_id: undefined, emoji: customEmoji }))).toMatchObject({
    kind: 'clear_emoji', memberId: null, emojiKey: 'custom:' + custom,
  });
});

describe('signed reaction role work', () => {
  let mf: Miniflare, db: D1Database, env: Env;
  beforeAll(async () => {
    mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'reaction-rules' } });
    db = await mf.getD1Database('DB') as unknown as D1Database;
    const dir = new URL('../migrations/', import.meta.url);
    for (const name of (await readdir(dir)).sort()) {
      const sql = await readFile(new URL(name, dir), 'utf8');
      for (const statement of sql.replace(/^--.*$/gm, '').split(';').filter(s => s.trim())) await db.prepare(statement).run();
    }
    env = { DB: db, COMMUNITY_INGEST_ROOT: root, DISCORD_CLIENT_ID: bot, DISCORD_BOT_TOKEN: 'test-discord-token',
      COMMUNITY_REACTION_ROLES_ENABLED: 'true' };
    await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guild, 'Fixture', 'x', 'x').run();
    await db.prepare('INSERT INTO community_event_intake (guild_id,enabled) VALUES (?,1)').bind(guild).run();
    for (const emoji of ['unicode:⚙', 'custom:' + custom]) {
      await db.prepare(`INSERT INTO reaction_role_rules
        (guild_id,channel_id,message_id,emoji_key,role_id,revision,enabled_since,updated_by) VALUES (?,?,?,?,?,?,?,?)`)
        .bind(guild, channel, message, emoji, role, 'r1', now - 10_000, owner).run();
    }
  });
  afterAll(async () => { await mf?.dispose(); });

  async function signedRequest(event: ReactionRoleEvent, scope = guild, signedAt = now) {
    const signed = await signCommunityEvent(event, await deriveCommunityGuildKey(root, scope), signedAt);
    return handleCommunityIngest(new Request('https://test.invalid/api/internal/community/events', { ...signed, method: 'POST' }), env, signedAt);
  }
  const statuses = async () => (await db.prepare('SELECT status FROM reaction_role_work ORDER BY sequence')
    .all<{ status: string }>()).results.map(r => r.status);

  it('does not persist unmatched reactions and cancels queued grants on specific or bulk removals', async () => {
    expect((await signedRequest(normalize(frame('MESSAGE_REACTION_ADD', 1, { message_id: '190000000000000012' }))!)).status).toBe(204);
    expect((await signedRequest(normalize(frame('MESSAGE_REACTION_ADD', 1))!, '190000000000000050')).status).toBe(401);
    expect(await statuses()).toEqual([]);
    for (const event of [
      frame('MESSAGE_REACTION_ADD', 2), frame('MESSAGE_REACTION_ADD', 3, { emoji: customEmoji }),
      frame('MESSAGE_REACTION_REMOVE_EMOJI', 4, { emoji: customEmoji }), frame('MESSAGE_REACTION_REMOVE', 5),
      frame('MESSAGE_REACTION_ADD', 6, { emoji: customEmoji }), frame('MESSAGE_REACTION_REMOVE_ALL', 7),
    ]) expect((await signedRequest(normalize(event)!)).status).toBe(204);
    expect(await statuses()).toEqual(['cancelled', 'cancelled', 'cancelled']);
  });

  it('replays a scoped Gateway add once and uses fresh reaction and membership checks before any role write', async () => {
    const packet = frame('MESSAGE_REACTION_ADD', 8);
    const checkpoint = { sequence: 7, sessionId: 'fixture', resumeUrl: 'wss://gateway.discord.gg' };
    const memberDelivery = vi.fn();
    const deliver = async (event: ReactionRoleEvent) => { expect((await signedRequest(event)).status).toBe(204); };
    const next = await consumeGatewayDispatch(packet, checkpoint, memberDelivery, now, deliver);
    expect(next?.sequence).toBe(8);
    await consumeGatewayDispatch(packet, checkpoint, memberDelivery, now, deliver);
    expect(memberDelivery).not.toHaveBeenCalled();
    let writes = 0;
    const fetcher: FetchLike = async (input, options) => {
      const url = new URL(String(input));
      const path = url.pathname;
      if (options?.method === 'PUT') {
        writes++;
        expect(path).toBe('/api/v10/guilds/' + guild + '/members/' + member + '/roles/' + role);
        return new Response(null, { status: 204 });
      }
      if (path.includes('/reactions/')) {
        expect(url.searchParams.get('after')).toBe((BigInt(member) - 1n).toString());
        expect(url.searchParams.get('type')).toBe('0');
        return Response.json([{ id: member }]);
      }
      if (path.includes('/messages/')) return Response.json({ id: message, channel_id: channel, author: { id: bot }, reactions: [{ emoji: regularEmoji }] });
      if (path.endsWith('/members/' + bot)) return Response.json({ user: { id: bot }, roles: [botRole] });
      if (path.endsWith('/members/' + member)) return Response.json({ user: { id: member }, roles: [], pending: false,
        joined_at: new Date(now - 5000).toISOString() });
      if (path.endsWith('/channels')) return Response.json([{ id: channel, type: 0, permission_overwrites: [] }]);
      return Response.json({ id: guild, owner_id: owner, roles: [
        { id: guild, name: '@everyone', position: 0, permissions: '1024' },
        { id: role, name: 'Participant', position: 1, permissions: '0' },
        { id: botRole, name: 'Bot', position: 2, permissions: '8' },
      ] });
    };
    expect(await runReactionRoleTick(env, fetcher, now + 4999)).toBe(0);
    await Promise.all([runReactionRoleTick(env, fetcher, now + 5000), runReactionRoleTick(env, fetcher, now + 5000)]);
    expect(await statuses()).toEqual(['cancelled', 'cancelled', 'cancelled', 'accepted']);
    expect(writes).toBe(1);
    await signedRequest(normalize(frame('MESSAGE_REACTION_REMOVE_ALL', 9))!);
    expect(await runReactionRoleTick(env, fetcher, now + 6000)).toBe(0);
    expect(writes).toBe(1);
  });
});
