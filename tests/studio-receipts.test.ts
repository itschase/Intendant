import { afterEach, expect, it, vi } from 'vitest';
import { handleGetEmbedPublication } from '../worker/routes/embeds';
import type { Env } from '../worker/types';

const guildId = '100000000000000001';
const otherGuild = '100000000000000002';
const id = 'pub_11111111-1111-4111-8111-111111111111';
const mocks = vi.hoisted(() => ({ session: vi.fn(), authorize: vi.fn() }));
vi.mock('../worker/routes/auth', () => ({ resolveAuthenticatedSession: mocks.session }));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: mocks.authorize }));
afterEach(() => vi.resetAllMocks());

it('rejects malformed or unauthorized exact lookups before touching publication records', async () => {
  const prepare = vi.fn();
  const env = { DB: { prepare } } as unknown as Env;
  const request = new Request('https://example.com/');
  const fetcher = vi.fn();
  expect((await handleGetEmbedPublication(request, env, guildId, 'a broad search', fetcher)).status).toBe(400);
  expect(mocks.session).not.toHaveBeenCalled();
  expect((await handleGetEmbedPublication(request, env, guildId, id, fetcher)).status).toBe(401);
  mocks.session.mockResolvedValue({ session: { user_id: guildId } });
  mocks.authorize.mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 403 }) });
  expect((await handleGetEmbedPublication(request, env, guildId, id, fetcher)).status).toBe(403);
  mocks.authorize.mockResolvedValueOnce({ ok: true, guild: { id: otherGuild } });
  expect((await handleGetEmbedPublication(request, env, guildId, id, fetcher)).status).toBe(403);
  expect(prepare).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

it('looks up one Studio-only receipt using both exact ID and authorized guild, without loading its payload', async () => {
  const first = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id, guildId, isTest: 1, status: 'ambiguous' });
  const bind = vi.fn(() => ({ first }));
  const prepare = vi.fn<(query: string) => { bind: typeof bind }>(() => ({ bind }));
  const env = { DB: { prepare } } as unknown as Env;
  mocks.session.mockResolvedValue({ session: { user_id: guildId } });
  mocks.authorize.mockResolvedValue({ ok: true, guild: { id: guildId } });
  const request = new Request('https://example.com/');
  const fetcher = vi.fn();
  expect((await handleGetEmbedPublication(request, env, guildId, id, fetcher)).status).toBe(404);
  const result = await handleGetEmbedPublication(request, env, guildId, id, fetcher);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(await result.json()).toEqual({ record: { id, guildId, isTest: true, status: 'ambiguous' } });
  expect(bind).toHaveBeenNthCalledWith(1, id, guildId);
  expect(bind).toHaveBeenNthCalledWith(2, id, guildId);
  expect(prepare.mock.calls[0][0]).toMatch(/WHERE id = \? AND guild_id = \?[\s\S]*template_id NOT GLOB 'alert_tpl_\*'[\s\S]*actor_user_id <> 'system_social' LIMIT 1/);
  expect(prepare.mock.calls[0][0]).not.toMatch(/payload_snapshot_json|webhook_id|INSERT|UPDATE|DELETE/);
  expect(fetcher).not.toHaveBeenCalled();
});
