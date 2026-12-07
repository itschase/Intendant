import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { applyNetworkChange, loadNetworkWorkspace } from '../worker/lib/network-console';
import { handleNetworkConsole, parseNetworkChange } from '../worker/routes/network-console';
import { authorizeGuildLive } from '../worker/routes/guilds';
import type { Env } from '../worker/types';

vi.mock('../worker/routes/auth', () => ({
  resolveAuthenticatedSession: async () => ({ session: { csrf_token_hash: await (await import('../worker/lib/crypto')).sha256Hex('fixture-csrf-token') } }),
}));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: vi.fn() }));

const owner = '170000000000000001';
const peer = '170000000000000002';
const second = '170000000000000003';
const unrelated = '170000000000000004';
const inbound = { direction: 'inbound', otherGuildId: owner } as const;
const outbound = { direction: 'outbound', otherGuildId: peer } as const;
const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'network-console' } });
let db: D1Database;

beforeAll(async () => {
  db = await mf.getD1Database('DB') as unknown as D1Database;
  const ddl = await readFile(new URL('../migrations/0024_network_console.sql', import.meta.url), 'utf8');
  for (const stmt of ddl.split(';').filter((sql) => sql.trim())) await db.prepare(stmt).run();
}, 15_000);

afterAll(async () => { await mf.dispose(); });

it('keeps private defaults, limits changes to each side, and hides peers after consent is revoked', async () => {
  const mutate = (guild: string, input: Parameters<typeof applyNetworkChange>[3], label = 'Fixture server') => applyNetworkChange(db, guild, label, input);
  const load = (guild: string) => loadNetworkWorkspace(db, guild);
  expect(await mutate(owner, { action: 'invite', peerGuildId: peer })).toBe(false);
  expect(await mutate(owner, { action: 'save', name: 'Fixture network' })).toBe(true);
  expect(await mutate(owner, { action: 'invite', peerGuildId: peer })).toBe(true);
  expect(await mutate(owner, { action: 'invite', peerGuildId: peer })).toBe(false);
  expect(await load(unrelated)).toEqual({ ownedName: null, links: [], directories: [] });
  expect((await load(peer)).links[0]).toMatchObject({ state: 'pending', ownDirectory: false, mutualDirectory: false });
  expect(await mutate(owner, { ...outbound, action: 'accept' })).toBe(false);
  expect(await mutate(unrelated, { ...inbound, action: 'accept' })).toBe(false);
  expect(await mutate(peer, { ...inbound, action: 'directory', enabled: true })).toBe(false);
  expect(await mutate(peer, { ...inbound, action: 'accept' })).toBe(true);
  expect(await mutate(peer, { ...inbound, action: 'accept' })).toBe(false);
  expect(await mutate(owner, { ...outbound, action: 'directory', enabled: true })).toBe(true);
  expect((await load(owner)).directories).toEqual([]);
  expect(await mutate(peer, { ...inbound, action: 'directory', enabled: true }, 'Opted in')).toBe(true);
  expect((await load(owner)).directories[0].members).toEqual([{ guildId: peer, label: 'Opted in' }]);
  expect(await mutate(owner, { action: 'invite', peerGuildId: second })).toBe(true);
  expect(await mutate(second, { ...inbound, action: 'accept' })).toBe(true);
  expect((await load(second)).directories).toEqual([]);
  await mutate(owner, { ...outbound, otherGuildId: second, action: 'directory', enabled: true });
  await mutate(second, { ...inbound, action: 'directory', enabled: true }, 'Second peer');
  expect((await load(second)).directories[0].members).toContainEqual({ guildId: peer, label: 'Opted in' });
  expect(await mutate(peer, { ...inbound, action: 'pause' })).toBe(true);
  expect((await load(second)).directories[0].members).not.toContainEqual({ guildId: peer, label: 'Opted in' });
  expect(await mutate(peer, { ...inbound, action: 'resume' })).toBe(false);
  expect(await mutate(owner, { ...outbound, action: 'resume' })).toBe(true);
  expect(await mutate(peer, { ...inbound, action: 'accept' })).toBe(true);
  expect((await load(peer)).links[0]).toMatchObject({ state: 'active', ownDirectory: false, mutualDirectory: false });
  expect(await mutate(peer, { ...inbound, action: 'disconnect' })).toBe(true);
  expect((await load(peer)).links).toEqual([]);
});

it('blocks a live administrator from reading owner settings and blocks foreign origins before authorization', async () => {
  const env = { DB: db } as Env;
  const url = `https://app.example/api/guilds/${owner}/network`;
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, guild: { id: owner, name: 'Administered guild', owner: false, permissions: '8', icon: null }, reason: 'administrator' });
  const blocked = await handleNetworkConsole(new Request(url), env, owner);
  expect(blocked.status).toBe(403);
  expect(await blocked.json()).toMatchObject({ code: 'OWNER_REQUIRED' });
  vi.mocked(authorizeGuildLive).mockClear();
  const crossOrigin = await handleNetworkConsole(new Request(url, { method: 'POST', headers: { Origin: 'https://other.example' } }), env, owner);
  expect(crossOrigin.status).toBe(403);
  expect(authorizeGuildLive).not.toHaveBeenCalled();
});

it('rejects self-invites, malformed IDs, unsupported capabilities, and non-boolean switches', () => {
  expect(parseNetworkChange({ action: 'invite', peerGuildId: owner }, owner)).toBeNull();
  expect(parseNetworkChange({ action: 'invite', peerGuildId: '123abc' }, owner)).toBeNull();
  expect(parseNetworkChange({ ...outbound, action: 'role-sync', enabled: true }, owner)).toBeNull();
  expect(parseNetworkChange({ ...outbound, action: 'directory', enabled: 'true' }, owner)).toBeNull();
  expect(parseNetworkChange({ ...outbound, action: 'directory', enabled: false }, owner)).toEqual({ ...outbound, action: 'directory', enabled: false });
});
it('round trips a change through the owner route with same-origin CSRF and scopes the returned state', async () => {
  const env = { DB: db } as Env;
  const url = `https://app.example/api/guilds/${unrelated}/network`;
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, guild: { id: unrelated, name: 'Unrelated guild', owner: true, permissions: '8', icon: null }, reason: 'owner' });
  const post = (token: string) => handleNetworkConsole(new Request(url, {
    method: 'POST', headers: { Origin: 'https://app.example', 'x-csrf-token': token },
    body: JSON.stringify({ action: 'save', name: 'Unrelated network' }),
  }), env, unrelated);
  expect((await post('not-the-csrf-token')).status).toBe(403);
  const saved = await post('fixture-csrf-token');
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual({ ownedName: 'Unrelated network', links: [], directories: [] });
  const read = await handleNetworkConsole(new Request(url), env, unrelated);
  expect(read.headers.get('cache-control')).toBe('no-store');
  expect(await read.json()).toEqual({ ownedName: 'Unrelated network', links: [], directories: [] });
});
