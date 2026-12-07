import { expect, it, vi } from 'vitest';
import { handleNetworkRoleSync } from '../worker/routes/network-role-sync';
import type { Env } from '../worker/types';

const actor = '100000000000000001';
const source = '200000000000000001';
const peer = '200000000000000002';
const mock = vi.hoisted(() => ({ authorize: vi.fn(), first: vi.fn() }));
vi.mock('../worker/routes/auth', () => ({ resolveAuthenticatedSession: async () => ({ session: { user_id: actor } }) }));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: mock.authorize }));

it('offers current role names only on an active connection and only to their verified owner', async () => {
  mock.authorize.mockResolvedValue({ ok: true, reason: 'owner' });
  const env = { DB: { prepare: () => ({ bind: () => ({ first: mock.first }) }) }, DISCORD_BOT_TOKEN: 'test-token' } as unknown as Env;
  const req = new Request('https://example.com/api/guilds/' + source + '/network/role-sync?view=roles&ownerGuildId=' + source + '&peerGuildId=' + peer);
  let ownsPeer = false;
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const guild = String(input).split('/').at(-1);
    const roles = [{ id: guild, name: '@everyone' }, { id: '200000000000000009', name: 'Bot', managed: true }, { id: '200000000000000010', name: 'Creators' }];
    return Response.json({ id: guild, owner_id: guild === source || ownsPeer ? actor : '100000000000000003', roles });
  });
  mock.first.mockResolvedValueOnce(null);
  expect((await handleNetworkRoleSync(req, env, source, fetcher)).status).toBe(404);
  expect(fetcher).not.toHaveBeenCalled();
  mock.first.mockResolvedValue({ ok: true });
  const privatePeer = await (await handleNetworkRoleSync(req, env, source, fetcher)).json();
  const choices = [{ id: '200000000000000010', name: 'Creators' }];
  expect(privatePeer).toEqual({ source: choices, target: null });
  ownsPeer = true;
  const both = await (await handleNetworkRoleSync(req, env, source, fetcher)).json();
  expect(both).toEqual({ source: choices, target: choices });
  expect(fetcher).toHaveBeenCalledTimes(4);
});
