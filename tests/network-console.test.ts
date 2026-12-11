import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { applyNetworkChange, loadNetworkWorkspace } from '../worker/lib/network-console';
import { handleNetworkConsole, parseNetworkChange } from '../worker/routes/network-console';
import { authorizeGuildLive } from '../worker/routes/guilds';
import { handleNetworkRoleSync } from '../worker/routes/network-role-sync';
import type { Env } from '../worker/types';

vi.mock('../worker/routes/auth', () => ({
  resolveAuthenticatedSession: async (request: Request) => ({ session: { user_id: request.headers.get('x-fixture-actor'), csrf_token_hash: await (await import('../worker/lib/crypto')).sha256Hex('fixture-csrf-token') } }),
}));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: vi.fn() }));

const owner = '170000000000000001';
const peer = '170000000000000002';
const second = '170000000000000003';
const unrelated = '170000000000000004';
const inbound = { direction: 'inbound', otherGuildId: owner } as const;
const outbound = { direction: 'outbound', otherGuildId: peer } as const;
const mf = new Miniflare({
  modules: true,
  compatibilityDate: '2025-01-01',
  // Exercise RequestInit in the actual Workers runtime, not the Node fetch implementation.
  script: `export default { fetch(request) {
    const redirect = new URL(request.url).searchParams.get('redirect');
    return new Response(new Request('https://discord.com/api/v10/gateway', { redirect }).redirect);
  } }`,
  d1Databases: { DB: 'network-console' },
});
let db: D1Database;

beforeAll(async () => {
  db = await mf.getD1Database('DB') as unknown as D1Database;
  for (const migration of ['0001_initial.sql', '0004_embed_studio_social_alerts.sql', '0024_network_console.sql', '0028_network_role_sync.sql', '0044_network_social_routes.sql']) {
    const ddl = await readFile(new URL('../migrations/' + migration, import.meta.url), 'utf8');
    for (const stmt of ddl.replace(/^--.*$/gm, '').split(';').filter((sql) => sql.trim())) await db.prepare(stmt).run();
  }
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

it('allows a current Administrator to read their network, but blocks Manage Server and foreign origins', async () => {
  const env = { DB: db } as Env;
  const url = `https://app.example/api/guilds/${owner}/network`;
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, guild: { id: owner, name: 'Administered guild', owner: false, permissions: '8', icon: null }, reason: 'administrator' });
  expect((await handleNetworkConsole(new Request(url), env, owner)).status).toBe(200);
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, guild: { id: owner, name: 'Managed guild', owner: false, permissions: '32', icon: null }, reason: 'manage_guild' });
  const blocked = await handleNetworkConsole(new Request(url), env, owner);
  expect(blocked.status).toBe(403);
  expect(await blocked.json()).toMatchObject({ code: 'NETWORK_ADMIN_REQUIRED' });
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

it('uses one fresh viewer lookup and verifies installed ownership before creating direct links', async () => {
  const source = '170000000000000061';
  const ownedPeer = '170000000000000062';
  const managedPeer = '170000000000000063';
  const stalePeer = '170000000000000064';
  const lostBot = '170000000000000065';
  const actor = '170000000000000066';
  const differentOwner = '170000000000000067';
  const administratorPeer = '170000000000000068';
  const secondAdministratorPeer = '170000000000000069';
  const env = { DB: db, DISCORD_BOT_TOKEN: 'fixture-token' } as Env;
  const guild = (id: string, owner: boolean, permissions = '8') => ({ id, owner, permissions, name: 'Fixture ' + id, icon: null });
  await applyNetworkChange(db, source, 'Source', { action: 'save', name: 'Same owner network' });
  vi.mocked(authorizeGuildLive).mockClear();
  vi.mocked(authorizeGuildLive).mockResolvedValue({
    ok: true, reason: 'owner', guild: guild(source, true),
    liveGuilds: [guild(source, true), guild(ownedPeer, true), guild(managedPeer, false, '32'), guild(stalePeer, true), guild(lostBot, true)],
  });
  const fetcher = vi.fn(async (input: RequestInfo | URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://discord.com');
    expect(init?.method ?? 'GET').toBe('GET');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bot fixture-token');
    const id = url.pathname.split('/').at(-1);
    if (id === lostBot) return new Response(null, { status: 404 });
    return Response.json({ id, owner_id: id === stalePeer || id === managedPeer || id === administratorPeer || id === secondAdministratorPeer ? differentOwner : actor });
  });
  const post = (action: 'connect' | 'invite', peerGuildId: string) => handleNetworkConsole(new Request('https://app.example/api/guilds/' + source + '/network', {
    method: 'POST', headers: { Origin: 'https://app.example', 'x-csrf-token': 'fixture-csrf-token', 'x-fixture-actor': actor },
    body: JSON.stringify({ action, peerGuildId, verifiedCommonOwner: true }),
  }), env, source, fetcher as Parameters<typeof handleNetworkConsole>[3]);
  expect((await post('connect', managedPeer)).status).toBe(403);
  expect((await post('invite', unrelated)).status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
  expect((await post('connect', stalePeer)).status).toBe(403);
  expect((await post('connect', lostBot)).status).toBe(409);
  expect((await loadNetworkWorkspace(db, source)).links).toHaveLength(0);
  expect(await applyNetworkChange(db, source, 'Source', { action: 'connect', peerGuildId: ownedPeer })).toBe(false);
  const active = await post('connect', ownedPeer);
  expect(active.status).toBe(200);
  expect(await active.json()).toMatchObject({ links: [{ peerGuildId: ownedPeer, state: 'active', ownDirectory: false, mutualDirectory: false }], directories: [] });
  const pending = await post('invite', managedPeer);
  expect(pending.status).toBe(200);
  expect(await pending.json()).toMatchObject({ links: [{ state: 'active' }, { peerGuildId: managedPeer, state: 'pending', ownDirectory: false, mutualDirectory: false }] });
  expect(vi.mocked(authorizeGuildLive)).toHaveBeenCalledTimes(6);
  expect(vi.mocked(authorizeGuildLive)).toHaveBeenLastCalledWith(expect.anything(), env, source, fetcher, { includeLiveGuilds: true });
  await applyNetworkChange(db, source, 'Source', { action: 'invite', peerGuildId: administratorPeer });
  vi.mocked(authorizeGuildLive).mockResolvedValue({
    ok: true, reason: 'administrator', guild: guild(source, false),
    liveGuilds: [guild(source, false), guild(administratorPeer, false), guild(secondAdministratorPeer, false), guild(managedPeer, false, '32')],
  });
  expect((await post('invite', administratorPeer)).status).toBe(403);
  expect((await post('connect', managedPeer)).status).toBe(403);
  expect((await post('connect', administratorPeer)).status).toBe(200);
  expect((await post('connect', secondAdministratorPeer)).status).toBe(200);
  expect((await loadNetworkWorkspace(db, source)).links).toEqual(expect.arrayContaining([
    expect.objectContaining({ peerGuildId: administratorPeer, state: 'active', ownDirectory: false }),
    expect.objectContaining({ peerGuildId: secondAdministratorPeer, state: 'active', ownDirectory: false }),
  ]));
});

it('syncs roles only after rechecking both consenting owners and the exact member, and never removes roles', async () => {
  const source = '170000000000000011';
  const target = '170000000000000012';
  const sourceOwner = '170000000000000021';
  const targetOwner = '170000000000000022';
  const sourceRole = '170000000000000031';
  const targetRole = '170000000000000032';
  const bot = '170000000000000041';
  const botRole = '170000000000000042';
  const member = '170000000000000051';
  const secondMember = '170000000000000052';
  const env = { DB: db, DISCORD_CLIENT_ID: bot, DISCORD_BOT_TOKEN: 'fixture-token' } as Env;
  await applyNetworkChange(db, source, 'Role source', { action: 'save', name: 'Role network' });
  await applyNetworkChange(db, source, 'Role source', { action: 'invite', peerGuildId: target });
  await applyNetworkChange(db, target, 'Role target', { action: 'accept', direction: 'inbound', otherGuildId: source });
  let observedSourceOwner = sourceOwner;
  let targetPermission = '8';
  let putResult = 204;
  const writes: string[] = [];
  const role = (id: string, position: number, permissions = '0') => ({ id, position, permissions });
  const fetcher = vi.fn(async (input: RequestInfo | URL | string, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (init?.method === 'PUT') {
      writes.push(path);
      return new Response(null, { status: putResult });
    }
    if (path.endsWith('/' + source)) return Response.json({ id: source, owner_id: observedSourceOwner, roles: [role(sourceRole, 1)] });
    if (path.endsWith('/' + target)) return Response.json({ id: target, owner_id: targetOwner, roles: [
      role(target, 0), role(targetRole, 1, targetPermission), role(botRole, 2, '268435456'),
    ] });
    if (path.endsWith('/channels')) return Response.json([]);
    if (path.endsWith('/' + bot)) return Response.json({ user: { id: bot }, roles: [botRole] });
    for (const id of [member, secondMember]) {
      if (path.endsWith('/' + id)) return Response.json({ user: { id }, roles: path.includes(source) ? [sourceRole] : [] });
    }
    return new Response(null, { status: 404 });
  });
  const post = (guildId: string, actorId: string, body: unknown) => {
    vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, guild: { id: guildId, name: 'Fixture', owner: true, permissions: '8', icon: null }, reason: 'owner' });
    return handleNetworkRoleSync(new Request(`https://app.example/api/guilds/${guildId}/network/role-sync`, {
      method: 'POST', headers: { Origin: 'https://app.example', 'x-csrf-token': 'fixture-csrf-token', 'x-fixture-actor': actorId },
      body: JSON.stringify(body),
    }), env, guildId, fetcher as Parameters<typeof handleNetworkRoleSync>[3]);
  };
  const proposed = await post(source, sourceOwner, { action: 'propose', ownerGuildId: source, peerGuildId: target, sourceRoleId: sourceRole, targetRoleId: targetRole });
  expect(proposed.status).toBe(200);
  const mappingId = (await proposed.json() as { mappings: { id: string }[] }).mappings[0].id;
  const sync = { action: 'sync', mappingId, memberId: member };
  expect((await post(source, sourceOwner, { action: 'approve', mappingId })).status).toBe(409);
  expect((await post(target, targetOwner, sync)).status).toBe(409);
  expect((await post(target, targetOwner, { action: 'approve', mappingId })).status).toBe(200);
  expect((await post(target, '170000000000000023', sync)).status).toBe(409);
  expect(await (await post(target, targetOwner, sync)).json()).toEqual({ outcome: 'rejected' });
  observedSourceOwner = targetOwner;
  targetPermission = '0';
  expect(await (await post(target, targetOwner, sync)).json()).toEqual({ outcome: 'rejected' });
  expect(writes).toEqual([]);
  observedSourceOwner = sourceOwner;
  putResult = 503;
  expect(await (await post(target, targetOwner, sync)).json()).toEqual({ outcome: 'uncertain' });
  expect(await (await post(target, targetOwner, sync)).json()).toEqual({ outcome: 'limited' });
  expect(writes).toEqual([`/api/v10/guilds/${target}/members/${member}/roles/${targetRole}`]);
  expect((await db.prepare('SELECT status FROM network_role_sync_attempts WHERE mapping_id = ? AND member_id = ?').bind(mappingId, member).first())).toEqual({ status: 'uncertain' });
  putResult = 204;
  expect(await (await post(target, targetOwner, { ...sync, memberId: secondMember })).json()).toEqual({ outcome: 'applied' });
  expect(writes).toHaveLength(2);
  expect(await applyNetworkChange(db, source, 'Role source', { action: 'pause', direction: 'outbound', otherGuildId: target })).toBe(true);
  expect((await db.prepare('SELECT id FROM network_role_mappings WHERE id = ?').bind(mappingId).first())).toBeNull();
  expect((await post(target, targetOwner, sync)).status).toBe(409);
});

it('reads only the bounded recent destination checks for its owner, without showing members or hitting Discord again', async () => {
  const destination = '170000000000000095';
  const separate = '170000000000000096';
  const actor = '170000000000000097';
  const now = Date.now();
  const privateMember = 'private-test-member';
  const privateMapping = 'private-test-mapping';
  const attempts = Array.from({ length: 25 }, (_, index) => ({
    id: 'ledger-' + index, guild: destination, started: now - index * 1000,
    status: (['uncertain', 'pending', 'applied', 'rejected'] as const)[index % 4],
  }));
  attempts.push({ id: 'older', guild: destination, started: now - 86400010, status: 'applied' },
    { id: 'different-server', guild: separate, started: now, status: 'rejected' },
    { id: 'expired-different-server', guild: separate, started: now - 86400010, status: 'applied' },
    { id: 'future-different-server', guild: separate, started: now + 300000, status: 'pending' });
  await db.batch(attempts.map(({ id, guild, started, status }) =>
    db.prepare('INSERT INTO network_role_sync_attempts(id,mapping_id,target_guild_id,member_id,started_ms,status) VALUES(?,?,?,?,?,?)')
      .bind(id, privateMapping, guild, privateMember, started, status)));
  const fetcher = vi.fn();
  const check = (guildId: string) => handleNetworkRoleSync(new Request(`https://app.example/api/guilds/${guildId}/network/role-sync?view=recent-checks&targetGuildId=${separate}`,
    { headers: { 'x-fixture-actor': actor } }),
    { DB: db } as Env, guildId, fetcher);
  const guild = { id: destination, name: 'Destination', owner: false, permissions: '8', icon: null };
  vi.mocked(authorizeGuildLive).mockResolvedValueOnce({ ok: true, guild, reason: 'administrator' });
  expect((await check(destination)).status).toBe(403);
  vi.mocked(authorizeGuildLive).mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 403 }) });
  expect((await check(separate)).status).toBe(403);
  vi.mocked(authorizeGuildLive).mockResolvedValueOnce({ ok: true, guild: { ...guild, owner: true }, reason: 'owner' });
  const receipt = await check(destination);
  expect(receipt.headers.get('Cache-Control')).toBe('no-store');
  const rows = await receipt.json();
  expect(rows).toEqual({ checkedAt: expect.any(Number), checks: attempts.slice(0, 20).map(attempt => ({
    startedAt: attempt.started, status: attempt.status,
  })) });
  expect(JSON.stringify(rows)).not.toMatch(/private-test|different-server|suggested/);
  vi.mocked(authorizeGuildLive).mockResolvedValueOnce({ ok: true, guild: { ...guild, id: separate, owner: true }, reason: 'owner' });
  expect(await (await check(separate)).json()).toEqual({ checkedAt: expect.any(Number), checks: [{ startedAt: now, status: 'rejected' }] });
  expect(fetcher).not.toHaveBeenCalled();
  expect(await db.prepare('SELECT COUNT(*) AS total FROM network_role_sync_attempts WHERE target_guild_id=?').bind(destination).first('total')).toBe(26);
});

it('rechecks transient Discord errors for both exact installations without creating a link', async () => {
  const source = '170000000000000111';
  const target = '170000000000000112';
  const actor = '170000000000000113';
  const env = { DB: db, DISCORD_BOT_TOKEN: 'fixture-token' } as Env;
  const guild = (id: string, name: string) => ({ id, owner: true, permissions: '8', name, icon: null });
  vi.mocked(authorizeGuildLive).mockResolvedValue({
    ok: true, reason: 'owner', guild: guild(source, 'Origin'),
    liveGuilds: [guild(source, 'Origin'), guild(target, 'Destination')],
  });
  const url = 'https://app.example/api/guilds/' + source + '/network?verifyPeer=' + target;
  const check = (fetcher: Parameters<typeof handleNetworkConsole>[3]) => handleNetworkConsole(
    new Request(url, { headers: { 'x-fixture-actor': actor } }), env, source, fetcher);
  let targetReads = 0;
  const recovered = await check(async input => {
    const id = new URL(String(input)).pathname.split('/').at(-1);
    if (id === target && targetReads++ === 0) return new Response(null, { status: 503 });
    return Response.json({ id });
  });
  expect(targetReads).toBe(2);
  expect(await recovered.json()).toEqual({ ready: true, mode: 'connect' });
  const throttled = await check(async input => {
    const id = new URL(String(input)).pathname.split('/').at(-1);
    return id === target ? new Response(null, { status: 429, headers: { 'retry-after': '60' } })
      : Response.json({ id, owner_id: actor });
  });
  expect(throttled.status).toBe(429);
  expect(await throttled.json()).toMatchObject({ code: 'NETWORK_INSTALLATION_THROTTLED', error: expect.stringContaining('Destination') });
  const redirected = vi.fn(async (input: unknown, init?: Pick<RequestInit, 'redirect'>) => {
    expect(await (await mf.dispatchFetch('https://fixture.test/?redirect=' + init?.redirect)).text()).toBe('manual');
    const id = new URL(String(input)).pathname.split('/').at(-1);
    return id === target ? new Response(null, { status: 302, headers: { Location: 'https://other.example' } })
      : Response.json({ id, owner_id: actor });
  });
  const refused = await check(redirected);
  expect(refused.status).toBe(503);
  expect(redirected).toHaveBeenCalledTimes(2);
  expect(redirected.mock.calls.every(([input]) => new URL(String(input)).origin === 'https://discord.com')).toBe(true);
  const wrongGuild = await check(async input => Response.json({ id: String(input).endsWith(target) ? unrelated : source }));
  expect(wrongGuild.status).toBe(503);
  expect(await wrongGuild.json()).toMatchObject({ code: 'NETWORK_INSTALLATION_UNAVAILABLE', error: expect.stringContaining('Destination') });
  expect((await loadNetworkWorkspace(db, source)).links).toHaveLength(0);
});
