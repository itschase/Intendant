import { beforeEach, expect, it, vi } from 'vitest';
import { handleRoleReorder, parseRoleReorder } from '../worker/routes/role-reorder';
import { sha256Hex } from '../worker/lib/crypto';
import { resolveAuthenticatedSession } from '../worker/routes/auth';
import { ensureGuildParentRow } from '../worker/lib/embeds-store';
import { insertAuditEventIdempotent } from '../worker/lib/db';
import type { FetchLike } from '../worker/lib/discord-api';
import type { Env } from '../worker/types';

vi.mock('../worker/routes/auth', () => ({ resolveAuthenticatedSession: vi.fn() }));
vi.mock('../worker/lib/embeds-store', () => ({ ensureGuildParentRow: vi.fn() }));
vi.mock('../worker/lib/db', () => ({ insertAuditEventIdempotent: vi.fn() }));

const origin = 'https://intendant.test';
const id = (n: number) => String(100000000000000000n + BigInt(n));
const [guild, actor, bot, owner, top, botRole, manager, a, b, anchor, c] = Array.from({length: 11}, (_, index) => id(index + 1));
const manage = String(1n << 28n);
const role = (id: string, position: number, permissions = '0', managed = false) =>
  ({ id, name: 'Role ' + id, position, managed, permissions });
const roles = [role(top, 30), role(botRole, 25, manage, true), role(manager, 20, manage),
  role(a, 15), role(b, 12), role(anchor, 8, '0', true), role(c, 5), role(guild, 0)];
const env = { APP_ORIGIN: origin, DISCORD_CLIENT_ID: bot, DISCORD_BOT_TOKEN: 'test-bot', DB: {} } as Env;
const csrf = 'synthetic-valid-csrf-token';
const moved = [top, botRole, manager, b, a, anchor, c, guild];
const noChange = roles.map(role => role.id);
const expected = roles.map(({id, position}) => ({ id, position }));
const body = (mode: 'apply' | 'preview', orderedIds = moved) => ({ mode, orderedIds, expected });
function request(payload: unknown, headers = { Origin: origin, 'x-csrf-token': csrf }) {
  return new Request(origin + '/api/guilds/' + guild + '/roles/reorder', { method: 'POST', headers, body: JSON.stringify(payload) });
}
function rest({ guildOwner = owner, inventory = roles, patchReply }: {
  guildOwner?: string; inventory?: typeof roles; patchReply?: Response;
} = {}) {
  return vi.fn<FetchLike>().mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith('/users/@me')) return Response.json({ id: actor });
    if (url.endsWith('/guilds/' + guild)) return Response.json({ id: guild, name: 'Test', owner_id: guildOwner, roles: inventory });
    if (url.endsWith('/members/' + bot)) return Response.json({ user: { id: bot }, roles: [botRole] });
    if (url.endsWith('/members/' + actor)) return Response.json({ user: { id: actor }, roles: [manager] });
    if (url.endsWith('/roles') && init?.method === 'PATCH' && patchReply) return patchReply;
    throw new Error('Unexpected Discord request');
  });
}
const apply = (fetcher: FetchLike, payload: unknown = body('apply')) => handleRoleReorder(request(payload), env, guild, fetcher);

beforeEach(async () => {
  vi.resetAllMocks();
  vi.mocked(resolveAuthenticatedSession).mockResolvedValue({
    session: { user_id: actor, username: 'operator', global_name: null, csrf_token_hash: await sha256Hex(csrf) },
    accessToken: 'test-oauth', csrfToken: csrf,
  } as NonNullable<Awaited<ReturnType<typeof resolveAuthenticatedSession>>>);
});

it('requires a complete unique snapshot and matching permutation', () => {
  expect(parseRoleReorder(body('apply'))).toEqual(body('apply'));
  expect(parseRoleReorder({ ...body('apply'), orderedIds: [a, ...moved.slice(1)] })).toBeNull();
  expect(parseRoleReorder({ ...body('apply'), expected: [...expected, expected[0]] })).toBeNull();
  expect(parseRoleReorder({ ...body('apply'), token: 'unexpected' })).toBeNull();
});

it('blocks cross-origin, invalid CSRF, and oversized input before calling Discord', async () => {
  const fetcher = rest();
  expect((await handleRoleReorder(request(body('apply'), { Origin: 'https://outside.test', 'x-csrf-token': csrf }), env, guild, fetcher)).status).toBe(403);
  expect((await handleRoleReorder(request(body('apply'), { Origin: origin, 'x-csrf-token': 'incorrect' }), env, guild, fetcher)).status).toBe(403);
  expect((await apply(fetcher, 'x'.repeat(33_000))).status).toBe(413);
  expect(fetcher).not.toHaveBeenCalled();
});

it('requires the current OAuth identity', async () => {
  const fetcher = rest().mockResolvedValueOnce(Response.json({ id: bot }));
  expect((await apply(fetcher)).status).toBe(401);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('allows a Manage Roles operator without Manage Server to preview usefully, without writes', async () => {
  const fetcher = rest();
  expect(await (await apply(fetcher, body('preview'))).json()).toMatchObject({
    status: 'ready', lockedRoleIds: [top, botRole, manager, anchor, guild],
  });
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(ensureGuildParentRow).not.toHaveBeenCalled();
  expect(insertAuditEventIdempotent).not.toHaveBeenCalled();
});

it('owner may preview without a manager membership lookup, and leaves tied positions selectable', async () => {
  const fetcher = rest({guildOwner: actor, inventory: roles.map(role => role.id === b ? {...role, position: 15} : role)});
  expect(await (await apply(fetcher, {
    ...body('preview', noChange), expected: expected.map(role => role.id === b ? {...role, position: 15} : role),
  })).json()).toMatchObject({ status: 'unchanged', lockedRoleIds: [top, botRole, anchor, guild] });
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('requires current human Manage Roles and separately requires the bot hierarchy and authority', async () => {
  const humanDenied = rest({inventory: roles.map(role => role.id === manager ? {...role, permissions: String(1n << 5n)} : role)});
  expect((await apply(humanDenied)).status).toBe(403);
  const botDenied = rest({guildOwner: actor, inventory: roles.map(role => role.id === botRole ? {...role, permissions: '0'} : role)});
  expect(await (await apply(botDenied)).json()).toMatchObject({status: 'blocked'});
  expect(insertAuditEventIdempotent).not.toHaveBeenCalled();
});

it('rejects stale positions and forbids crossing protected roles even when their indices stay fixed', async () => {
  const stale = { ...body('apply'), expected: expected.map(role => role.id === b ? {...role, position: 11} : role) };
  expect(await (await apply(rest(), stale)).json()).toMatchObject({status: 'blocked', detail: expect.stringMatching(/changed/i)});
  const across = body('apply', [top, botRole, manager, c, b, anchor, a, guild]);
  expect(await (await apply(rest(), across)).json()).toMatchObject({status: 'blocked', detail: expect.stringMatching(/protected/i)});
  const ceiling = body('apply', [top, botRole, a, manager, b, anchor, c, guild]);
  expect(await (await apply(rest(), ceiling)).json()).toMatchObject({status: 'blocked'});
  expect(insertAuditEventIdempotent).not.toHaveBeenCalled();
});

it('sends one bounded PATCH, verifies effective order, and records audited positions', async () => {
  const positions = [{id: a, position: 12}, {id: b, position: 15}];
  const fetcher = rest({patchReply: Response.json(roles.map(role => ({
    ...role, position: positions.find(edit => edit.id === role.id)?.position ?? role.position,
  })))});
  expect(await (await apply(fetcher)).json()).toMatchObject({status: 'applied'});
  expect(fetcher).toHaveBeenCalledTimes(5);
  expect(fetcher).toHaveBeenLastCalledWith(expect.stringMatching(/\/roles$/), expect.objectContaining({
    method: 'PATCH', body: JSON.stringify(positions),
  }));
  expect(insertAuditEventIdempotent).toHaveBeenCalledExactlyOnceWith(env.DB, expect.objectContaining({
    action: 'role.reorder', guildId: guild, actorUserId: actor, outcome: 'ok',
    detail: {status: 'applied', positions},
  }));
});

it('never retries throttling or an ambiguous success, and surfaces audit write failures', async () => {
  const limited = rest({patchReply: new Response(null, {status: 429, headers: {'retry-after': '2.5'}})});
  expect(await (await apply(limited)).json()).toMatchObject({status: 'blocked', retryAfterSeconds: 3});
  expect(limited).toHaveBeenCalledTimes(5);
  vi.mocked(insertAuditEventIdempotent).mockRejectedValueOnce(new Error('audit unavailable'));
  const mismatch = rest({patchReply: Response.json(roles)});
  expect(await (await apply(mismatch)).json()).toMatchObject({status: 'unknown', auditRecorded: false});
  expect(mismatch).toHaveBeenCalledTimes(5);
});

it('moves tied neutral colors past a managed role without editing it or allowing a move above the bot', async () => {
  const first = id(30), second = id(31);
  const inventory = [...roles.slice(0, -1), { ...role(first, 1), color: 0x1baa55 }, { ...role(second, 1), color: 0x559aff }, roles.at(-1)!];
  const orderedIds = [top, botRole, manager, a, first, second, b, anchor, c, guild];
  const payload = { mode: 'apply', orderedIds, expected: inventory.map(({ id, position }) => ({ id, position })) };
  const fetcher = rest({ guildOwner: actor, inventory });
  const fallback = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (input, init) => {
    if (init?.method !== 'PATCH') return fallback(input, init);
    const patches = JSON.parse(String(init.body)) as { id: string; position: number }[];
    expect(patches.map(patch => patch.id)).not.toContain(anchor);
    expect(patches.map(patch => patch.id)).not.toContain(botRole);
    return Response.json(inventory.map(role => ({ ...role, position: patches.find(patch => patch.id === role.id)?.position ?? role.position })));
  });
  expect(await (await apply(fetcher, payload)).json()).toMatchObject({ status: 'applied' });
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1);
  const denied = rest({ guildOwner: actor, inventory });
  expect(await (await apply(denied, { ...payload, orderedIds: [top, first, botRole, manager, a, second, b, anchor, c, guild] })).json()).toMatchObject({ status: 'blocked' });
  expect(denied.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
});
