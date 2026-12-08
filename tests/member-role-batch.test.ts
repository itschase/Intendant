import { beforeEach, expect, it, vi } from 'vitest';
import { handleMemberRoleBatch, parseMemberRoleBatch } from '../worker/routes/member-role-batch';
import { sha256Hex } from '../worker/lib/crypto';
import { resolveAuthenticatedSession } from '../worker/routes/auth';
import { ensureGuildParentRow } from '../worker/lib/embeds-store';
import { insertAuditEventIdempotent } from '../worker/lib/db';
import type { FetchLike } from '../worker/lib/discord-api';
import type { Env } from '../worker/types';

vi.mock('../worker/routes/auth', () => ({ resolveAuthenticatedSession: vi.fn() }));
vi.mock('../worker/lib/embeds-store', () => ({ ensureGuildParentRow: vi.fn() }));
vi.mock('../worker/lib/db', () => ({ insertAuditEventIdempotent: vi.fn() }));

const id = (i: number) => String(100000000000000000n + BigInt(i));
const [guild, actor, owner, bot, botRole, managerRole, roleId, first, second, third, channel] = Array.from({length: 11}, (_, i) => id(i+1));
const host = 'https://intendant.test';
const env = { APP_ORIGIN: host, DISCORD_CLIENT_ID: bot, DISCORD_BOT_TOKEN: 'test-bot', DB: {} } as Env;
const csrf = 'synthetic-csrf-token';
const plan = { mode: 'preview', roleId, operation: 'add', memberIds: [first, second, third] } as const;
const manage = String(1n << 28n);
const role = (roleId: string, position: number, permissions: string) => ({ id: roleId, name: 'Event Crew', position, permissions, managed: false });
type Setup = { ownerId?: string; managerPermissions?: string; candidatePermissions?: string; holdsFirst?: boolean;
  holdsSecond?: boolean; holdsThird?: boolean; override?: boolean; targetHigher?: boolean; replies?: Response[] };
function fixture(options: Setup = {}) {
  const roles = [role(guild, 0, '0'), role(botRole, 5, manage), role(managerRole, 3, options.managerPermissions ?? manage),
    role(roleId, 1, options.candidatePermissions ?? '0')];
  const writes: string[] = [];
  const replies = [...options.replies ?? []];
  const fetcher = vi.fn<FetchLike>().mockImplementation(async (url, init) => {
    const address = String(url);
    if (init?.method === 'PUT' || init?.method === 'DELETE') {
      writes.push(init.method + ':' + address.split('/').slice(-3, -2)[0]);
      return replies.shift() ?? new Response(null, { status: 204 });
    }
    if (address.endsWith('/users/@me')) return Response.json({ id: actor });
    if (address.endsWith('/guilds/' + guild)) return Response.json({ id: guild, name: 'Test', owner_id: options.ownerId ?? owner, roles });
    if (address.endsWith('/channels')) return Response.json([{ id: channel, permission_overwrites: options.override
      ? [{ id: roleId, type: 0, allow: '0', deny: '1024' }] : [] }]);
    const memberId = address.split('/').at(-1)!;
    if (![bot, actor, first, second, third].includes(memberId)) throw new Error('Unexpected member');
    const memberRoles = memberId === bot ? [botRole] : memberId === actor || (memberId === first && options.targetHigher)
      ? [managerRole] : (memberId === first && options.holdsFirst) || (memberId === second && (options.holdsSecond ?? true)) ||
        (memberId === third && options.holdsThird) ? [roleId] : [];
    return Response.json({ user: { id: memberId }, roles: memberRoles });
  });
  return { fetcher, writes };
}
function call(fake: ReturnType<typeof fixture>, payload: unknown = plan, requestOrigin = host) {
  return handleMemberRoleBatch(new Request(host + '/', { method: 'POST', body: JSON.stringify(payload),
    headers: { Origin: requestOrigin, 'X-CSRF-Token': csrf } }), env, guild, fake.fetcher);
}
async function preview(fake: ReturnType<typeof fixture>, changes: Record<string, unknown> = {}) {
  return (await call(fake, { ...plan, ...changes })).json<{ review?: string }>();
}

beforeEach(async () => {
  vi.resetAllMocks();
  vi.mocked(resolveAuthenticatedSession).mockResolvedValue({
    session: { user_id: actor, username: 'operator', global_name: null, csrf_token_hash: await sha256Hex(csrf) },
    accessToken: 'test-oauth', csrfToken: csrf,
  } as NonNullable<Awaited<ReturnType<typeof resolveAuthenticatedSession>>>);
});

it('rejects malformed, repeated, oversized, and cross-origin requests before provider calls', async () => {
  expect(parseMemberRoleBatch({ ...plan, memberIds: [first, first] })).toBeNull();
  expect(parseMemberRoleBatch({ ...plan, memberIds: Array.from({length: 11}, (_, i) => id(i + 40)) })).toBeNull();
  expect(parseMemberRoleBatch({ ...plan, mode: 'apply' })).toBeNull();
  const fake = fixture();
  expect((await call(fake, plan, 'https://outside.test')).status).toBe(403);
  expect((await call(fake, 'x'.repeat(2049))).status).toBe(413);
  expect(fake.fetcher).not.toHaveBeenCalled();
});

it('checks manager and member hierarchy separately and keeps preview read-only', async () => {
  const denied = fixture({ managerPermissions: '0' });
  expect((await call(denied)).status).toBe(403);
  const higher = fixture({ targetHigher: true });
  expect(await preview(higher)).toMatchObject({ rows: [{ id: first, status: 'blocked' }, {status: 'unchanged'}, {status: 'ready'}] });
  expect((await preview(higher)).review).toBeUndefined();
  expect(higher.writes).toEqual([]);
  expect(insertAuditEventIdempotent).not.toHaveBeenCalled();
});

it('checks channel denies and new guild privileges independently', async () => {
  for (const fake of [fixture({ override: true }), fixture({ candidatePermissions: '1024' })]) {
    expect(await preview(fake)).toMatchObject({ rows: expect.arrayContaining([expect.objectContaining({ status: 'blocked' })]) });
    expect(fake.writes).toEqual([]);
  }
});

it('binds apply to freshly checked membership and selection', async () => {
  const { review } = await preview(fixture());
  expect(review).toMatch(/^\d{13}\.[a-f0-9]{64}$/);
  for (const [fake, change] of [[fixture({ holdsFirst: true }), {}], [fixture(), { memberIds: [first, third] }],
    [fixture(), { operation: 'remove' }]] as const) {
    const result = await (await call(fake, { ...plan, ...change, mode: 'apply', review })).json();
    expect(result).toMatchObject({ detail: expect.stringMatching(/expired or Discord changed/) });
    expect(fake.writes).toEqual([]);
  }
  expect(ensureGuildParentRow).not.toHaveBeenCalled();
});

it('adds only missing roles sequentially, skips existing roles, and records one report', async () => {
  const fake = fixture();
  const { review } = await preview(fake);
  expect(fake.fetcher).toHaveBeenCalledTimes(8);
  const result = await (await call(fake, { ...plan, mode: 'apply', review })).json();
  expect(result).toMatchObject({ rows: [{ status: 'applied' }, { status: 'unchanged' }, { status: 'applied' }] });
  expect(fake.writes).toEqual(['PUT:' + first, 'PUT:' + third]);
  expect(fake.fetcher).toHaveBeenCalledTimes(18);
  expect(insertAuditEventIdempotent).toHaveBeenCalledExactlyOnceWith(env.DB, expect.objectContaining({
    guildId: guild, actorUserId: actor, action: 'role.membership_batch', outcome: 'ok',
  }));
});

it('removes only the selected role and never retries an ambiguous or throttled write', async () => {
  for (const [status, rowStatus] of [[429, 'blocked'], [500, 'unknown']] as const) {
    const fake = fixture({ ownerId: actor, holdsFirst: true, holdsThird: true,
      replies: [new Response(null, { status: 204 }), new Response(null, { status, headers: { 'Retry-After': '9' } })] });
    const remove = { ...plan, operation: 'remove' };
    const { review } = await preview(fake, remove);
    const result = await (await call(fake, { ...remove, mode: 'apply', review })).json();
    expect(result).toMatchObject({ rows: [{ status: 'applied' }, { status: rowStatus }, { status: 'not_attempted' }],
      ...(status === 429 ? { retryAfterSeconds: 9 } : {}) });
    expect(fake.writes).toEqual(['DELETE:' + first, 'DELETE:' + second]);
  }
});

it('does not write to Discord when audit storage is unavailable before apply', async () => {
  const fake = fixture();
  const { review } = await preview(fake);
  vi.mocked(ensureGuildParentRow).mockRejectedValueOnce(new Error('unavailable'));
  expect((await call(fake, { ...plan, mode: 'apply', review })).status).toBe(503);
  expect(fake.writes).toEqual([]);
});
