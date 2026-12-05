import { describe, expect, it, vi } from 'vitest';
import { deleteDiscordBotMessage, deleteDiscordWebhookMessage, fetchBotGuildMembership, fetchUserGuildsLive, type FetchLike } from '../worker/lib/discord-api';
import { readGuildWithRetry } from '../src/lib/guild-read-retry';
import type { Env } from '../worker/types';

const guild = { id: '400000000000000001', name: 'Test guild', icon: null, owner: false, permissions: '32' };
const botEnv = { DISCORD_BOT_TOKEN: 'valid-test-bot-token' } as Env;
const getJson = (response: Response) => response.json();
const unavailable = (hint?: string) => Response.json({
  code: 'DISCORD_AUTHORITY_UNAVAILABLE', error: 'Discord verification unavailable',
}, { status: 503, headers: hint ? { 'Retry-After': hint } : undefined });

describe('Discord authority recovery', () => {
  it('retries a short Discord rate limit from the JSON body and evaluates the live response', async () => {
    const stub = vi.fn<FetchLike>()
      .mockResolvedValueOnce(Response.json({ retry_after: 0.02 }, { status: 429 }))
      .mockResolvedValueOnce(Response.json([guild]));
    expect(await fetchUserGuildsLive('example', stub)).toEqual([guild]);
    expect(stub).toHaveBeenCalledTimes(2);
  });

  it('preserves a long retry hint without polling Discord prematurely', async () => {
    const stub = vi.fn<FetchLike>().mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '12' } }));
    await expect(fetchUserGuildsLive('example', stub)).rejects.toMatchObject({ status: 429, retryAfterSeconds: 12 });
    expect(stub).toHaveBeenCalledTimes(1);
  });

  it('never retries explicit authorization denial', async () => {
    const stub = vi.fn<FetchLike>().mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(fetchUserGuildsLive('example', stub)).rejects.toMatchObject({ status: 401 });
    expect(stub).toHaveBeenCalledTimes(1);
  });

  it('waits and retries the dashboard read, but surfaces long rate limits', async () => {
    const recovering = vi.fn<FetchLike>()
      .mockResolvedValueOnce(unavailable('0.03'))
      .mockResolvedValueOnce(Response.json({ installed: true }));
    expect(await readGuildWithRetry('/api/guilds/test', getJson, recovering)).toEqual({ installed: true });
    expect(recovering).toHaveBeenCalledTimes(2);
    const rateLimited = vi.fn<FetchLike>().mockResolvedValueOnce(unavailable('30'));
    await expect(readGuildWithRetry('/api/guilds/test', getJson, rateLimited)).rejects.toMatchObject({ code: 'DISCORD_AUTHORITY_UNAVAILABLE' });
    expect(rateLimited).toHaveBeenCalledTimes(1);
  });

  it('discovers bot membership across pages without calling individual guilds', async () => {
    const first = [...Array(200)].map((_, index) => ({ id: String(400000000000000001n + BigInt(index)) }));
    const stub = vi.fn<FetchLike>()
      .mockResolvedValueOnce(Response.json(first))
      .mockResolvedValueOnce(Response.json([{ id: '400000000000000201' }]));
    const membership = await fetchBotGuildMembership(botEnv, stub);
    expect(membership.complete).toBe(true);
    expect(membership.ids.size).toBe(201);
    expect(stub.mock.calls[1]?.[0]).toContain('after=400000000000000200');
    expect(stub.mock.calls[0]?.[1]?.headers).toMatchObject({ Authorization: 'Bot valid-test-bot-token' });
  });

  it('does not assert absent membership during Discord downtime', async () => {
    const stub = vi.fn<FetchLike>().mockResolvedValueOnce(unavailable('12'));
    expect(await fetchBotGuildMembership(botEnv, stub)).toEqual({ ids: new Set(), complete: false });
  });
});


describe('Discord alert message removal', () => {
  it('treats Unknown Message as removed without masking a lost channel or webhook', async () => {
    const absent = vi.fn<FetchLike>().mockResolvedValueOnce(Response.json({ code: 10008 }, { status: 404 }));
    const webhookMessageGone = vi.fn<FetchLike>().mockResolvedValueOnce(Response.json({ code: 10008 }, { status: 404 }));
    const channelGone = vi.fn<FetchLike>().mockResolvedValueOnce(Response.json({ code: 10003 }, { status: 404 }));
    const webhookGone = vi.fn<FetchLike>().mockResolvedValueOnce(Response.json({ code: 10015 }, { status: 404 }));
    const target = { targetChannelOrThreadId: guild.id, messageId: '400000000000000010' };
    expect(await deleteDiscordBotMessage(botEnv, target, absent)).toMatchObject({ ok: true, alreadyMissing: true });
    expect(await deleteDiscordWebhookMessage({
      discordWebhookId: guild.id, decryptedToken: 'test-fixture-token', messageId: target.messageId,
    }, webhookMessageGone)).toMatchObject({ ok: true, alreadyMissing: true });
    expect(await deleteDiscordBotMessage(botEnv, target, channelGone)).toMatchObject({ ok: false, status: 404 });
    expect(await deleteDiscordWebhookMessage({
      discordWebhookId: guild.id, decryptedToken: 'test-fixture-token', messageId: target.messageId,
    }, webhookGone)).toMatchObject({ ok: false, status: 404 });
  });
});
