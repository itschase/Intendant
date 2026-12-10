import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleBatchRoleDisplay, parseRoleDisplayBatch } from '../worker/routes/batch-role-display';
import { sha256Hex } from '../worker/lib/crypto';
import { resolveAuthenticatedSession } from '../worker/routes/auth';
import { ensureGuildParentRow } from '../worker/lib/embeds-store';
import { insertAuditEventIdempotent } from '../worker/lib/db';
import type { FetchLike } from '../worker/lib/discord-api';
import type { Env } from '../worker/types';

vi.mock('../worker/routes/auth', () => ({ resolveAuthenticatedSession: vi.fn() }));
vi.mock('../worker/lib/site-access', () => ({
  authorizeProtectedSiteRequest: vi.fn(async () => ({
    ok: true,
    access: { status: 'approved', allowed: true, isMaster: false, gateEnabled: false, canApply: false, application: null, publicReason: null, cooldownUntil: null },
    auth: null,
  })),
  readSiteAccessSettings: vi.fn(async () => ({ gateEnabled: false })),
}));
vi.mock('../worker/lib/embeds-store', () => ({ ensureGuildParentRow: vi.fn() }));
vi.mock('../worker/lib/db', () => ({ insertAuditEventIdempotent: vi.fn() }));

const origin = 'https://intendant.test';
const guildId = '100000000000000001';
const actorId = '100000000000000002';
const botId = '100000000000000003';
const botRole = '100000000000000004';
const roleA = '100000000000000005';
const roleB = '100000000000000006';
const managed = '100000000000000007';
const higher = '100000000000000008';
const csrf = 'synthetic-csrf-token';
const env = { APP_ORIGIN: origin, DISCORD_CLIENT_ID: botId, DISCORD_BOT_TOKEN: 'test-bot', DB: {} } as Env;
const role = (id: string, name: string, position: number, extras: Record<string, unknown> = {}) =>
  ({ id, name, position, hoist: false, managed: false, permissions: '0', ...extras });
const guild = { id: guildId, name: 'Test server', owner_id: actorId, roles: [
  role(guildId, '@everyone', 0), role(botRole, 'Intendant', 20, { managed: true, permissions: String(1n << 28n) }),
  role(roleA, 'Alpha', 10), role(roleB, 'Beta', 10), role(managed, 'Integration', 4, { managed: true }), role(higher, 'Staff', 23),
] };
const a = { id: roleA, expected: { name: 'Alpha', hoist: false }, update: { name: 'New Alpha', hoist: true } };
const b = { id: roleB, expected: { name: 'Beta', hoist: false }, update: { hoist: true } };
function request(body: unknown, headers: Record<string, string> = { Origin: origin, 'x-csrf-token': csrf }) {
  return new Request(origin + '/api/guilds/' + guildId + '/roles/batch-display', { method: 'POST', headers, body: JSON.stringify(body) });
}
function rest(...mutations: Array<Response | Error>) {
  return vi.fn<FetchLike>()
    .mockResolvedValueOnce(Response.json({ id: actorId }))
    .mockResolvedValueOnce(Response.json(guild))
    .mockResolvedValueOnce(Response.json({ user: { id: botId }, roles: [botRole] }))
    .mockImplementation(async () => {
      const result = mutations.shift();
      if (result instanceof Error) throw result;
      if (!result) throw new Error('Unexpected Discord write');
      return result;
    });
}
const statuses = async (reply: Response) => {
  expect(reply.status).toBe(200);
  const body = await reply.json() as { items: { id: string; status: string }[]; retryAfterSeconds?: number; auditRecorded?: boolean };
  return { ...body, status: body.items.map(item => item.status) };
};

beforeEach(async () => {
  vi.resetAllMocks();
  vi.mocked(resolveAuthenticatedSession).mockResolvedValue({
    session: { user_id: actorId, username: 'operator', global_name: null, csrf_token_hash: await sha256Hex(csrf) },
    accessToken: 'test-oauth', csrfToken: csrf,
  } as NonNullable<Awaited<ReturnType<typeof resolveAuthenticatedSession>>>);
});

describe('bulk role display', () => {
  it('rejects unbounded, duplicate, and extra fields instead of silently dropping them', () => {
    const body = { mode: 'apply', changes: [a] };
    expect(parseRoleDisplayBatch(body)).toEqual(body);
    for (const invalid of [
      { ...body, guildId },
      { ...body, changes: [a, a] },
      { ...body, changes: Array.from({ length: 11 }, () => a) },
      { ...body, changes: [{ ...a, id: '*' }] },
      { ...body, changes: [{ ...a, update: { name: 'reason\nfoo' } }] },
      { ...body, changes: [{ ...a, update: { hoist: true, permissions: '8' } }] },
      { ...body, changes: [{ ...a, update: { position: 12 } }] },
      { ...body, changes: [{ ...a, update: { name: ' ' } }] },
    ]) expect(parseRoleDisplayBatch(invalid)).toBeNull();
  });

  it('checks origin and CSRF before Discord and rejects oversized input without Discord requests', async () => {
    const fetcher = vi.fn<FetchLike>();
    expect((await handleBatchRoleDisplay(request({ mode: 'apply', changes: [a] }, { Origin: 'https://other.test' }), env, guildId, fetcher)).status).toBe(403);
    expect(resolveAuthenticatedSession).not.toHaveBeenCalled();
    expect((await handleBatchRoleDisplay(request({ mode: 'apply', changes: [a] }, { Origin: origin, 'x-csrf-token': 'a different token' }), env, guildId, fetcher)).status).toBe(403);
    expect((await handleBatchRoleDisplay(request('x'.repeat(13_000)), env, guildId, fetcher)).status).toBe(413);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('requires current OAuth identity and live ownership before reading the bot position', async () => {
    const fetcher = vi.fn<FetchLike>().mockResolvedValueOnce(Response.json({ id: actorId }))
      .mockResolvedValueOnce(Response.json({ ...guild, owner_id: roleA }));
    expect((await handleBatchRoleDisplay(request({ mode: 'preview', changes: [a] }), env, guildId, fetcher)).status).toBe(403);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const badSession = vi.fn<FetchLike>().mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await handleBatchRoleDisplay(request({ mode: 'apply', changes: [a] }), env, guildId, badSession)).status).toBe(401);
    expect(badSession).toHaveBeenCalledTimes(1);
  });

  it('checks preview without applying or writing audit rows', async () => {
    const fetcher = rest();
    const rows = await statuses(await handleBatchRoleDisplay(request({ mode: 'preview', changes: [a, {
      ...b, update: { hoist: false },
    }] }), env, guildId, fetcher));
    expect(rows.status).toEqual(['ready', 'unchanged']);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(ensureGuildParentRow).not.toHaveBeenCalled();
    expect(insertAuditEventIdempotent).not.toHaveBeenCalled();
  });

  it('rejects the complete apply if any selected role is stale, managed, default, missing or out of hierarchy', async () => {
    const fetcher = rest();
    const changes = [a, { ...b, expected: { name: 'Old Beta', hoist: false } },
      { ...b, id: managed, expected: { name: 'Integration', hoist: false } },
      { ...b, id: guildId, expected: { name: '@everyone', hoist: false } },
      { ...b, id: higher, expected: { name: 'Staff', hoist: false } },
      { ...b, id: '100000000000000123' }];
    expect((await statuses(await handleBatchRoleDisplay(request({ mode: 'apply', changes }), env, guildId, fetcher))).status)
      .toEqual(['not_attempted', 'blocked', 'blocked', 'blocked', 'blocked', 'blocked']);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(ensureGuildParentRow).not.toHaveBeenCalled();
  });

  it('does not apply when Discord no longer reports Manage Roles or returns an incomplete hierarchy', async () => {
    const permissionless = vi.fn<FetchLike>()
      .mockResolvedValueOnce(Response.json({ id: actorId }))
      .mockResolvedValueOnce(Response.json({ ...guild, roles: guild.roles.map(item => ({ ...item, permissions: '0' })) }))
      .mockResolvedValueOnce(Response.json({ user: { id: botId }, roles: [botRole] }));
    expect((await statuses(await handleBatchRoleDisplay(request({ mode: 'apply', changes: [a] }), env, guildId, permissionless))).status).toEqual(['blocked']);
    const incomplete = vi.fn<FetchLike>()
      .mockResolvedValueOnce(Response.json({ id: actorId }))
      .mockResolvedValueOnce(Response.json(guild))
      .mockResolvedValueOnce(Response.json({ user: { id: botId }, roles: [actorId] }));
    expect((await handleBatchRoleDisplay(request({ mode: 'apply', changes: [a] }), env, guildId, incomplete)).status).toBe(503);
    expect(permissionless.mock.calls).toHaveLength(3);
    expect(incomplete.mock.calls).toHaveLength(3);
    expect(ensureGuildParentRow).not.toHaveBeenCalled();
  });

  it('sends only changed display fields in input order and records bounded outcomes', async () => {
    const fetcher = rest(
      Response.json({ id: roleA, name: 'New Alpha', hoist: true }),
      Response.json({ id: roleB, name: 'Beta', hoist: true }),
    );
    const rows = await statuses(await handleBatchRoleDisplay(request({ mode: 'apply', changes: [a, b] }), env, guildId, fetcher));
    expect(rows.status).toEqual(['applied', 'applied']);
    expect(fetcher.mock.calls.slice(3).map(([url, init]) => [String(url), init?.method, init?.redirect, JSON.parse(String(init?.body))])).toEqual([
      ['https://discord.com/api/v10/guilds/' + guildId + '/roles/' + roleA, 'PATCH', 'manual', { name: 'New Alpha', hoist: true }],
      ['https://discord.com/api/v10/guilds/' + guildId + '/roles/' + roleB, 'PATCH', 'manual', { hoist: true }],
    ]);
    expect(insertAuditEventIdempotent).toHaveBeenCalledWith(env.DB, expect.objectContaining({
      guildId, actorUserId: actorId, detail: { results: [{ roleId: roleA, status: 'applied' }, { roleId: roleB, status: 'applied' }] },
    }));
  });

  it.each([
    { result: new Response(null, { status: 429, headers: { 'retry-after': '15' } }), status: 'failed', retry: 15 },
    { result: new Response(null, { status: 504 }), status: 'unknown' },
    { result: new Error('Synthetic interrupted connection'), status: 'unknown' },
    { result: Response.json({ id: roleB, name: 'Unrelated', hoist: true }), status: 'unknown' },
    { result: new Response(null, { status: 403 }), status: 'failed' },
  ])('stops the batch without retries after a $status outcome', async ({ result, status, retry }) => {
    const fetcher = rest(result);
    const reply = await statuses(await handleBatchRoleDisplay(request({ mode: 'apply', changes: [a, b] }), env, guildId, fetcher));
    expect(reply.status).toEqual([status, 'not_attempted']);
    expect(reply.retryAfterSeconds).toBe(retry);
    expect(fetcher.mock.calls).toHaveLength(4);
  });
});

it('routes a POST through Worker and blocks every role held by Intendant, even below its highest role', async () => {
  const { createWorkerHandler } = await import('../worker');
  const fetcher = vi.fn<FetchLike>().mockResolvedValueOnce(Response.json({ id: actorId }))
    .mockResolvedValueOnce(Response.json(guild))
    .mockResolvedValueOnce(Response.json({ user: { id: botId }, roles: [botRole, roleA] }));
  const worker = createWorkerHandler({ fetcher });
  const response = await worker.fetch(request({ mode: 'apply', changes: [a, b] }), env);
  expect((await statuses(response)).status).toEqual(['blocked', 'not_attempted']);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(ensureGuildParentRow).not.toHaveBeenCalled();
  const wrongMethod = await worker.fetch(new Request(origin + '/api/guilds/' + guildId + '/roles/batch-display'), env);
  expect(wrongMethod.status).toBe(405);
});

it('never returns details from Discord error bodies or thrown network failures', async () => {
  const sensitive = 'synthetic credential and raw request detail';
  const fetcher = rest(Response.json({ message: sensitive }, { status: 403 }));
  const reply = await handleBatchRoleDisplay(request({ mode: 'apply', changes: [a, b] }), env, guildId, fetcher);
  const text = await reply.text();
  expect(text).not.toContain(sensitive);
  expect(text).not.toContain('New Alpha');
  expect(text).not.toContain('test-bot');
});
