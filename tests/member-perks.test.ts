import { readdir, readFile } from 'node:fs/promises';
import { URL as NodeURL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { memberPerkPath, safeRewardUrl } from '../shared/member-perks';
import { sanitizeAppReturnPath } from '../src/lib/routing';
import { sha256Hex } from '../worker/lib/crypto';
import type { FetchLike } from '../worker/lib/discord-api';
import { handleMemberPerkClaim, handleMemberPerks } from '../worker/routes/member-perks';
import type { Env } from '../worker/types';

const guild = '190000000000000001', otherGuild = '190000000000000002';
const owner = '210000000000000001', member = '210000000000000002', member2 = '210000000000000003';
const noRole = '210000000000000004', notMember = '210000000000000005', pending = '210000000000000006';
const roleId = '220000000000000001';
const reward = 'https://example.org/private-reward?code=tiny-test-only';
const csrf = 'perk-synthetic-session-csrf';
const harness = vi.hoisted(() => ({ hash: '' }));
vi.mock('../worker/routes/auth', async importOriginal => ({
  ...await importOriginal<typeof import('../worker/routes/auth')>(),
  resolveAuthenticatedSession: async (request: Request) => {
    const user = request.headers.get('x-fixture-user');
    return user ? { session: { user_id: user, csrf_token_hash: harness.hash }, csrfToken: 'perk-synthetic-session-csrf' } : null;
  },
}));
vi.mock('../worker/routes/guilds', async importOriginal => ({
  ...await importOriginal<typeof import('../worker/routes/guilds')>(),
  authorizeGuildLive: async (auth: { session: { user_id: string } }) => ({
    ok: true, guild: { owner: auth.session.user_id === '210000000000000001', name: 'Perk Test Guild' },
  }),
}));

it('only preserves exact same-origin claim return paths and safe HTTPS reward links', () => {
  const path = memberPerkPath(guild, 'a'.repeat(32));
  expect(sanitizeAppReturnPath(path + '?next=https://evil.invalid')).toBe(path);
  expect(sanitizeAppReturnPath('//evil.invalid' + path)).toBe('/');
  expect(sanitizeAppReturnPath(path + '/extra')).toBe('/');
  expect(safeRewardUrl(reward)).toBe(reward);
  expect(safeRewardUrl('https://trusted.example@hostile.example/')).toBeNull();
  expect(safeRewardUrl('javascript:alert(0)')).toBeNull();
  expect(safeRewardUrl('https://127.0.0.1/')).toBeNull();
});

let mf: Miniflare;
let env: Env;
beforeAll(async () => {
  mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'member-perks' } });
  const db = await mf.getD1Database('DB') as unknown as D1Database;
  const dir = new NodeURL('../migrations/', import.meta.url);
  for (const name of (await readdir(dir)).filter(name => /^\d+.*\.sql$/.test(name)).sort()) {
    for (const statement of (await readFile(new NodeURL(name, dir), 'utf8')).replace(/^--.*$/gm, '').split(';').filter(s => s.trim())) {
      await db.prepare(statement).run();
    }
  }
  env = { DB: db, DISCORD_BOT_TOKEN: 'fixture-bot-token' };
  harness.hash = await sha256Hex(csrf);
});
afterAll(async () => { await mf?.dispose(); });

it('gates private links, enforces capacity atomically, and makes claim retries idempotent', async () => {
  const requests: string[] = [];
  const fetcher: FetchLike = vi.fn(async (url, init) => {
    const path = new URL(String(url)).pathname;
    requests.push(path);
    expect(init?.method === undefined || init?.method === 'GET').toBe(true);
    if (path.endsWith('/roles')) return Response.json([{ id: roleId, name: 'Supporter' }]);
    const user = path.split('/').at(-1);
    if (user === notMember) return new Response(null, { status: 404 });
    return Response.json({ user: { id: user }, roles: user === noRole ? [] : [roleId], pending: user === pending });
  });
  const headers = (user?: string, token = csrf) => ({
    ...(user ? { 'x-fixture-user': user } : {}), 'x-csrf-token': token, origin: 'https://fixture.example',
  });
  const endpoint = 'https://fixture.example/api/guilds/' + guild + '/community/member-perks';
  const manage = (user: string, payload?: Record<string, unknown>, token?: string) =>
    handleMemberPerks(new Request(endpoint, { headers: headers(user, token),
      ...(payload ? { method: 'POST', body: JSON.stringify(payload) } : {}) }), env, guild, fetcher);
  const settings = { title: 'Early access', description: 'Thanks!', requiredRoleId: roleId, claimCap: 1, rewardUrl: reward };
  expect((await manage(member, { action: 'create', settings })).status).toBe(403);
  expect((await manage(owner, { action: 'create', settings }, 'wrong')).status).toBe(403);
  expect(requests).toEqual([]);
  const created = await manage(owner, { action: 'create', settings });
  expect(created.status).toBe(201);
  const row = await created.json() as { perk: { id: string } };
  expect(JSON.stringify(row)).not.toContain('tiny-test-only');
  expect(await (await manage(owner)).text()).not.toContain('tiny-test-only');
  const id = row.perk.id;
  const claim = (user?: string, method = 'GET', tenant = guild, token?: string) =>
    handleMemberPerkClaim(new Request(endpoint + '/' + id, { method, headers: headers(user, token) }), env, tenant, id, fetcher);
  expect((await claim()).status).toBe(401);
  expect((await claim(member, 'GET', otherGuild)).status).toBe(404);
  expect((await claim(noRole)).status).toBe(404);
  expect((await claim(notMember)).status).toBe(404);
  expect((await claim(pending)).status).toBe(404);
  expect(await (await claim(member)).text()).not.toContain('tiny-test-only');
  expect((await claim(member, 'POST', guild, 'wrong')).status).toBe(403);
  const concurrent = await Promise.all([claim(member, 'POST'), claim(member2, 'POST')]);
  expect(concurrent.map(res => res.status).sort()).toEqual([200, 409]);
  const winner = concurrent[0].ok ? member : member2;
  const success = concurrent.find(res => res.ok)!;
  expect(await success.json()).toEqual({ rewardUrl: reward });
  const retries = await Promise.all([claim(winner, 'POST'), claim(winner, 'POST')]);
  expect(retries.every(res => res.ok)).toBe(true);
  expect(await env.DB.prepare('SELECT claim_count FROM member_perks WHERE guild_id=? AND id=?').bind(guild, id).first('claim_count')).toBe(1);
  const closedResponse = await manage(owner, { action: 'close', id });
  expect(closedResponse.status).toBe(200);
  const closed = (await closedResponse.json() as { perk: { closedAt: number } }).perk;
  expect((await claim(winner, 'POST')).status).toBe(409);

  const beforeArchive = requests.length;
  const archivedResponse = await handleMemberPerks(new Request(endpoint + '?scope=archived', { headers: headers(owner) }), env, guild, fetcher);
  expect(archivedResponse.status).toBe(200);
  const archived = await archivedResponse.json();
  expect(archived).toMatchObject({ perks: [{ id, claimCount: 1, claimCap: 1, closedAt: closed.closedAt }], nextCursor: null });
  expect(JSON.stringify(archived)).not.toContain('tiny-test-only');
  expect(requests).toHaveLength(beforeArchive); // No extra Discord role/member lookup

  expect((await manage(member, { action: 'restore', id, closedAt: closed.closedAt })).status).toBe(403);
  expect((await manage(owner, { action: 'restore', id, closedAt: closed.closedAt }, 'wrong')).status).toBe(403);
  expect((await manage(owner, { action: 'restore', id, closedAt: closed.closedAt - 1 })).status).toBe(409);
  const cross = await handleMemberPerks(new Request(endpoint.replace(guild, otherGuild), {
    method: 'POST', headers: headers(owner), body: JSON.stringify({ action: 'restore', id, closedAt: closed.closedAt }),
  }), env, otherGuild, fetcher);
  expect(cross.status).toBe(404);

  const restored = await manage(owner, { action: 'restore', id, closedAt: closed.closedAt });
  expect(restored.status).toBe(200);
  expect(await restored.json()).toEqual({ perk: {
    id, title: settings.title, description: settings.description, claimCount: 1, claimCap: 1, requiredRoleId: roleId,
    closedAt: null, createdAt: expect.any(Number),
  } });
  const otherMember = winner === member ? member2 : member;
  expect((await claim(otherMember, 'POST')).status).toBe(409);
  const receipt = await claim(winner, 'POST');
  expect(await receipt.json()).toEqual({ rewardUrl: reward });
  expect(await env.DB.prepare('SELECT claim_count FROM member_perks WHERE guild_id=? AND id=?').bind(guild, id).first('claim_count')).toBe(1);
});

it('paginates archived perks, only scoped to the guild, and refuses reopening at the active quota', async () => {
  const fetcher: FetchLike = vi.fn(async () => Response.json([]));
  const archiveGuild = '190000000000000003';
  const url = 'https://fixture.example/api/guilds/' + archiveGuild + '/community/member-perks';
  const headers = { 'x-fixture-user': owner, 'x-csrf-token': csrf, origin: 'https://fixture.example' };
  const manage = (query: string, payload?: Record<string, unknown>) => handleMemberPerks(new Request(url + query, {
    headers, ...(payload ? { method: 'POST', body: JSON.stringify(payload) } : {}),
  }), env, archiveGuild, fetcher);
  const active = await manage('', { action: 'create', settings: {
    title: 'Active seed', description: '', rewardUrl: reward, requiredRoleId: null, claimCap: 1,
  } });
  expect(active.status).toBe(201);
  await env.DB.batch(Array.from({ length: 31 }, (_, index) =>
    env.DB.prepare(`INSERT INTO member_perks(guild_id,id,title,description,reward_url,claim_cap,created_at,closed_at)
      VALUES(?,?,?,'',?,1,100,1000)`).bind(archiveGuild, (index + 1).toString(16).padStart(32, 'b'), 'Archived ' + index, reward)));
  await env.DB.batch(Array.from({ length: 29 }, (_, index) =>
    env.DB.prepare(`INSERT INTO member_perks(guild_id,id,title,description,reward_url,claim_cap,created_at)
      VALUES(?,?,?,'',?,1,100)`).bind(archiveGuild, (index + 1).toString(16).padStart(32, 'c'), 'Active ' + index, reward)));
  expect((await manage('?scope=archived&after=invalid')).status).toBe(400);
  const p1 = await (await manage('?scope=archived')).json() as { perks: { id: string; title: string }[]; nextCursor: string };
  expect(p1.perks).toHaveLength(30);
  expect(p1.nextCursor).toBeTruthy();
  const p2 = await (await manage('?scope=archived&after=' + encodeURIComponent(p1.nextCursor))).json() as { perks: { id: string }[]; nextCursor: string | null };
  expect(p2.perks).toHaveLength(1);
  expect(p1.perks.some(perk => perk.id === p2.perks[0].id)).toBe(false);
  expect(p2.nextCursor).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  const response = await manage('', { action: 'restore', id: p2.perks[0].id, closedAt: 1000 });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: 'PERK_LIMIT' });
});
