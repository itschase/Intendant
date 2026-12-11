import { readFile } from 'node:fs/promises';
import { URL as NodeURL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { deriveCommunityGuildKey, signCommunityEvent } from '../shared/community-ingest-auth';
import { createStickyActivityForwarder, projectStickyMessageEvent, type StickyMessageEvent } from '../shared/sticky-message-events';
import { reconcileStickyMessage } from '../worker/lib/sticky-messages';
import { handleCommunityIngest } from '../worker/routes/community-ingest';
import type { Env } from '../worker/types';

const now = 1_780_000_000_000;
const guildId = '130000000000000011';
const channelId = '130000000000000012';
const user = '130000000000000013';
const trigger = '130000000000000014';
const previous = '130000000000000015';
const replacement = '130000000000000016';
const otherGuild = '130000000000000017';
const root = 'x'.repeat(32);
const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response(); } }',
  d1Databases: { DB: 'sticky-fixture' } });
let db: D1Database;
const event = (observedAt = now): StickyMessageEvent => ({
  type: 'sticky_message_activity', version: 1, observedAt, guildId, channelId, messageId: trigger,
});
const track = () => db.prepare('SELECT last_message_id, old_message_id, state FROM sticky_messages WHERE guild_id=? AND channel_id=?').bind(guildId, channelId).first();
beforeAll(async () => {
  db = await mf.getD1Database('DB') as unknown as D1Database;
  const migration = await readFile(new NodeURL('../migrations/0047_sticky_messages.sql', import.meta.url), 'utf8');
  await db.prepare('CREATE TABLE guilds (id TEXT PRIMARY KEY)').run();
  await db.prepare('INSERT INTO guilds VALUES (?)').bind(guildId).run();
  await db.prepare(migration).run();
});
beforeEach(async () => {
  await db.prepare('DELETE FROM sticky_messages').run();
  await db.prepare('INSERT INTO sticky_messages (guild_id,channel_id,content,interval_ms,enabled,updated_at,last_message_id) VALUES (?,?,?,60000,1,?,?)')
    .bind(guildId,channelId,'Read this @everyone',now,previous).run();
});
afterAll(async () => mf.dispose());
async function post(item = event(), at = now, extras: Partial<Env> = {}, fetcher = vi.fn()) {
  const signed = await signCommunityEvent(item, await deriveCommunityGuildKey(root, item.guildId), at);
  const req = new Request('https://example.test/api/community/ingest', { ...signed, method: 'POST' });
  const env = { DB: db, COMMUNITY_INGEST_ROOT: root, DISCORD_BOT_TOKEN: 'test-token',
    COMMUNITY_STICKY_MESSAGES_ENABLED: 'true', ...extras } as Env;
  return handleCommunityIngest(req, env, at, { fetcher });
}

it('emits just scoped human activity metadata, throttles bursts, and does not request message content', async () => {
  const input = { id: trigger, guild_id: guildId, channel_id: channelId, type: 0, author: { id: user }, content: 'private', attachments: [{}] };
  const scope = new Set([guildId + ':' + channelId]);
  expect(projectStickyMessageEvent(input, now, scope)).toEqual(event());
  expect(projectStickyMessageEvent({ ...input, author: { id: user, bot: true } }, now, scope)).toBeNull();
  expect(projectStickyMessageEvent({ ...input, webhook_id: user }, now, scope)).toBeNull();
  expect(projectStickyMessageEvent({ ...input, type: 6 }, now, scope)).toBeNull();
  expect(projectStickyMessageEvent({ ...input, guild_id: otherGuild }, now, scope)).toBeNull();
  const deliver = vi.fn(async () => {});
  const forward = createStickyActivityForwarder(scope, deliver, new AbortController().signal);
  forward(input, now); forward(input, now + 100);
  await vi.waitFor(() => expect(deliver).toHaveBeenCalledTimes(1));
});

it('posts once under replay, suppresses mentions, saves the replacement before deleting the recorded prior message', async () => {
  const calls: string[] = [];
  const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    const action = init?.method ?? 'GET';
    calls.push(action + ' ' + path);
    if (action === 'GET') return Response.json({ id: channelId, guild_id: guildId, type: 0 });
    if (action === 'POST') {
      expect(JSON.parse(String(init?.body))).toMatchObject({
        content: 'Read this @everyone', nonce: trigger, enforce_nonce: true, allowed_mentions: { parse: [], roles: [] },
      });
      return Response.json({ id: replacement, channel_id: channelId });
    }
    expect(await track()).toMatchObject({ last_message_id: replacement, old_message_id: previous, state: 'cleanup' });
    return new Response(null, { status: 204 });
  });
  const responses = await Promise.all([post(event(), now, {}, fetcher), post(event(), now, {}, fetcher)]);
  expect(responses.map(r => r.status)).toEqual([204, 204]);
  expect((await post(event(now + 120000), now + 120000, {}, fetcher)).status).toBe(204);
  expect(calls.filter(call => call.startsWith('POST'))).toEqual(['POST /api/v10/channels/' + channelId + '/messages']);
  expect(calls.filter(call => call.startsWith('DELETE'))).toEqual(['DELETE /api/v10/channels/' + channelId + '/messages/' + previous]);
  expect(await track()).toEqual({ last_message_id: replacement, old_message_id: null, state: 'idle' });
});

it('does not send for mismatched channel ownership, old signals or a disabled server setting', async () => {
  const fetcher = vi.fn(async () => Response.json({ id: channelId, guild_id: otherGuild, type: 0 }));
  expect((await post(event(now - 60001), now, {}, fetcher)).status).toBe(204);
  expect(fetcher).not.toHaveBeenCalled();
  expect((await post(event(), now, {}, fetcher)).status).toBe(204);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await db.prepare('UPDATE sticky_messages SET enabled = 0').run();
  expect((await post(event(), now, {}, fetcher)).status).toBe(204);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await track()).toMatchObject({ last_message_id: previous, state: 'idle' });
});

it('preserves the previous post and does not retry after an ambiguous Discord response', async () => {
  const fetcher = vi.fn(async (_input: URL | RequestInfo, init?: RequestInit) => {
    if (!init?.method) return Response.json({ id: channelId, guild_id: guildId, type: 0 });
    if (init.method === 'POST') throw new TypeError('timeout');
    throw new Error('unexpected delete');
  });
  expect((await post(event(), now, {}, fetcher)).status).toBe(204);
  expect(await track()).toMatchObject({ last_message_id: previous, old_message_id: null, state: 'uncertain' });
  expect((await post({ ...event(now + 120000), messageId: '130000000000000020' }, now + 120000, {}, fetcher)).status).toBe(204);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('reconciles only a verified receipt and proves old-message removal without posting or deleting', async () => {
  await db.prepare("UPDATE sticky_messages SET state='uncertain', last_event_id=?, last_attempt_at=?").bind(trigger, now).run();
  const env = { DB: db, DISCORD_BOT_TOKEN: 'fixture-token', DISCORD_CLIENT_ID: user } as Env;
  let authorId = otherGuild;
  let oldCode = 10003;
  const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
    expect(init?.method ?? 'GET').toBe('GET');
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/' + previous)) return Response.json({ code: oldCode }, { status: 404 });
    if (path.endsWith('/' + replacement)) return Response.json({
      id: replacement, channel_id: channelId, author: { id: authorId }, content: 'Read this @everyone',
      timestamp: new Date(now + 1000).toISOString(), nonce: trigger,
    });
    return Response.json({ id: channelId, guild_id: guildId, type: 0 });
  });
  expect(await reconcileStickyMessage(env, guildId, channelId, replacement, now + 61_000, fetcher)).toBe(false);
  authorId = user;
  expect(await reconcileStickyMessage(env, guildId, channelId, replacement, now + 61_000, fetcher)).toBe(true);
  expect(await track()).toEqual({ last_message_id: replacement, old_message_id: previous, state: 'cleanup' });
  expect(await reconcileStickyMessage(env, guildId, channelId, null, now + 61_000, fetcher)).toBe(false);
  oldCode = 10008;
  expect(await reconcileStickyMessage(env, guildId, channelId, null, now + 61_000, fetcher)).toBe(true);
  expect(await track()).toEqual({ last_message_id: replacement, old_message_id: null, state: 'idle' });
});

it('rejects additional data instead of accepting a content-bearing activity envelope', async () => {
  const fetcher = vi.fn();
  const malicious = { ...event(), content: 'private' };
  expect((await post(malicious, now, {}, fetcher)).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});
