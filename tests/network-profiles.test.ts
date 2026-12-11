import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { parseNetworkProfileChange } from '../shared/network-profiles';
import { authorizeGuildLive } from '../worker/routes/guilds';
import { handleNetworkProfiles, loadNetworkProfiles, saveNetworkProfileChange } from '../worker/routes/network-profiles';
import type { Env } from '../worker/types';

vi.mock('../worker/routes/auth', () => ({
  resolveAuthenticatedSession: async () => ({ session: { user_id: '170000000000000010', csrf_token_hash: await (await import('../worker/lib/crypto')).sha256Hex('fixture-csrf-token') } }),
}));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: vi.fn() }));

const owner = '170000000000000010';
const peer = '170000000000000011';
const mf = new Miniflare({ modules: true, compatibilityDate: '2025-01-01',
  script: 'export default { fetch() { return new Response(null); } }', d1Databases: { DB: 'network-profiles' } });
let db: D1Database;
beforeAll(async () => {
  db = await mf.getD1Database('DB') as unknown as D1Database;
  const apply = async (migration: string) => {
    const sql = await readFile(new URL('../migrations/' + migration, import.meta.url), 'utf8');
    for (const statement of sql.split(';').filter(value => value.trim())) await db.prepare(statement).run();
  };
  await apply('0024_network_console.sql');
  await db.prepare('INSERT INTO server_networks (owner_guild_id, name) VALUES (?, ?)').bind(owner, 'Existing connection name').run();
  await db.prepare("INSERT INTO server_network_peers (owner_guild_id, peer_guild_id, state, owner_directory, peer_directory) VALUES (?, ?, 'active', 1, 1)").bind(owner, peer).run();
  await apply('0048_network_profiles.sql');
}, 45_000);
afterAll(() => mf.dispose());

it('validates bounded, plain-text inputs and rejects injected guild scope', () => {
  const input = { scope: 'network', displayName: ' Name ', description: ' Description ', accentHex: '#abc123', version: 0 };
  expect(parseNetworkProfileChange(input)).toEqual({ ...input, displayName: 'Name', description: 'Description', accentHex: '#ABC123' });
  for (const next of [{ accentHex: 'var(--red)' }, { version: -1 }, { displayName: 'a'.repeat(81) }, { description: 'a'.repeat(281) }, { guildId: peer }, { displayName: 'Line\nbreak' }]) {
    expect(parseNetworkProfileChange({ ...input, ...next })).toBeNull();
  }
});

it('upgrades existing topology without disclosure, prevents stale overwrites and can clear individual fields', async () => {
  expect(await loadNetworkProfiles(db, owner, 'Existing guild')).toEqual({
    networkName: 'Existing connection name', serverName: 'Existing guild',
    network: { displayName: '', description: '', accentHex: '', version: 0 },
    server: { label: '', description: '', version: 0 },
  });
  const network = { scope: 'network' as const, displayName: 'Internal name', description: 'Reserved for own operators', accentHex: '#ABC123', version: 0 };
  expect(await saveNetworkProfileChange(db, peer, network)).toBe(false);
  expect(await saveNetworkProfileChange(db, owner, network)).toBe(true);
  expect(await saveNetworkProfileChange(db, owner, { ...network, displayName: 'Stale overwrite' })).toBe(false);
  expect(await saveNetworkProfileChange(db, owner, { ...network, accentHex: '', version: 1 })).toBe(true);
  expect(await saveNetworkProfileChange(db, owner, { scope: 'server', label: 'Own guild label', description: '', version: 0 })).toBe(true);
  const saved = await loadNetworkProfiles(db, owner, 'Existing guild');
  expect(saved.network).toEqual({ displayName: 'Internal name', description: network.description, accentHex: '', version: 2 });
  expect(saved.networkName).toBe('Existing connection name');
  expect(await loadNetworkProfiles(db, peer, 'Peer guild')).toEqual({
    network: null, networkName: null, serverName: 'Peer guild', server: { label: '', description: '', version: 0 },
  });
});

it('uses current guild authority, rejects non-administrators and verifies the request before writes', async () => {
  const url = 'https://app.example/api/guilds/' + peer + '/network-profile';
  const fetcher = vi.fn();
  const env = { DB: db } as Env;
  const guild = { id: peer, name: 'Peer guild', owner: false, permissions: '32', icon: null };
  vi.mocked(authorizeGuildLive).mockResolvedValueOnce({ ok: true, guild, reason: 'manage_guild' });
  expect((await handleNetworkProfiles(new Request(url), env, peer, fetcher)).status).toBe(403);
  const post = (origin: string, body: string) => new Request(url, { method: 'POST', headers: { origin, 'x-csrf-token': 'fixture-csrf-token' }, body });
  const body = JSON.stringify({ scope: 'server', label: 'Peer operator label', description: '', version: 0 });
  vi.mocked(authorizeGuildLive).mockClear();
  expect((await handleNetworkProfiles(post('https://other.example', body), env, peer, fetcher)).status).toBe(403);
  expect((await handleNetworkProfiles(post('https://app.example', 'z'.repeat(4097)), env, peer, fetcher)).status).toBe(413);
  expect(authorizeGuildLive).not.toHaveBeenCalled();
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, guild: { ...guild, permissions: '8' }, reason: 'administrator' });
  const response = await handleNetworkProfiles(post('https://app.example', body), env, peer, fetcher);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toMatchObject({ network: null, server: { label: 'Peer operator label', version: 1 } });
  expect((await handleNetworkProfiles(post('https://app.example', body), env, peer, fetcher)).status).toBe(409);
  expect(fetcher).not.toHaveBeenCalled();
});
