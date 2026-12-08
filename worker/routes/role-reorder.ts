import { insertAuditEventIdempotent } from '../lib/db';
import type { FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isConfiguredValue, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { FULL_DISCORD_PERMISSIONS as bits, isRoleStrictlyLowerThan } from '../lib/roles';
import type { DiscordRole, Env } from '../types';
import { resolveAuthenticatedSession } from './auth';

const maxRoles = 300;
const maxBytes = 32_000;
const discordBase = 'https://discord.com/api/v10';
type Json = Record<string, unknown>;
type Position = { id: string; position: number };
type Reorder = { mode: 'preview' | 'apply'; expected: Position[]; orderedIds: string[] };
type Status = 'ready' | 'applied' | 'unchanged' | 'blocked' | 'unknown';
const record = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const snowflake = (value: unknown): value is string => typeof value === 'string' && isValidSnowflake(value);
const numericPosition = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function parseRoleReorder(raw: unknown): Reorder | null {
  if (!record(raw) || Object.keys(raw).length !== 3 || (raw.mode !== 'preview' && raw.mode !== 'apply') ||
      !Array.isArray(raw.expected) || !Array.isArray(raw.orderedIds) || raw.expected.length < 1 ||
      raw.expected.length > maxRoles || raw.expected.length !== raw.orderedIds.length) return null;
  const expected: Position[] = [];
  const ids = new Set<string>();
  for (const row of raw.expected as unknown[]) {
    if (!record(row) || Object.keys(row).length !== 2 || !snowflake(row.id) || !numericPosition(row.position) || ids.has(row.id)) return null;
    ids.add(row.id);
    expected.push({ id: row.id, position: row.position });
  }
  const orderedIds: string[] = [];
  for (const id of raw.orderedIds as unknown[]) {
    if (!snowflake(id) || !ids.delete(id)) return null;
    orderedIds.push(id);
  }
  return { mode: raw.mode, expected, orderedIds };
}

async function readBounded(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > maxBytes) throw new RangeError('Request body is too large.');
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let text = '';
  let count = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      count += chunk.value.byteLength;
      if (count > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new RangeError('Request body is too large.');
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } finally {
    reader.releaseLock();
  }
}

function sortRoles(guildId: string, raw: unknown): DiscordRole[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > maxRoles) return null;
  const roles: DiscordRole[] = [];
  const ids = new Set<string>();
  for (const item of raw as unknown[]) {
    if (!record(item) || !snowflake(item.id) || ids.has(item.id) || !numericPosition(item.position) ||
        typeof item.name !== 'string' || typeof item.permissions !== 'string' || !/^\d{1,40}$/.test(item.permissions) ||
        typeof item.managed !== 'boolean' || (item.tags != null && !record(item.tags))) return null;
    ids.add(item.id);
    roles.push(item as unknown as DiscordRole);
  }
  if (!roles.some(role => role.id === guildId && role.position === 0)) return null;
  return roles.sort((a, b) => a.id === b.id ? 0 : a.id === guildId ? 1 : b.id === guildId ? -1 : isRoleStrictlyLowerThan(a, b) ? 1 : -1);
}

function memberScope(raw: unknown, id: string, roles: DiscordRole[]) {
  if (!record(raw) || !record(raw.user) || raw.user.id !== id || raw.pending === true ||
      !Array.isArray(raw.roles) || !raw.roles.every(snowflake)) return null;
  const ids = new Set<string>(raw.roles);
  const highest = roles.find(role => ids.has(role.id));
  const held = roles.filter(role => ids.has(role.id));
  if (held.length !== ids.size) return null;
  const everyone = roles[roles.length - 1];
  const permissions = held.reduce((all, role) => all | BigInt(role.permissions), BigInt(everyone.permissions));
  return { ids, highest, canManage: (permissions & (bits.ADMINISTRATOR | bits.MANAGE_ROLES)) !== 0n };
}

function checkedPatch(plan: Reorder, roles: DiscordRole[], locked: Set<string>): Position[] | null {
  let segment = 0;
  const segments = new Map<string, number>();
  for (const role of roles) {
    if (locked.has(role.id)) segment++;
    else segments.set(role.id, segment);
  }
  const patch: Position[] = [];
  for (let index = 0; index < roles.length; index++) {
    const { id: current, position } = roles[index];
    const target = plan.orderedIds[index];
    if (target === current) continue;
    if (locked.has(current) || locked.has(target) || segments.get(target) !== segments.get(current)) return null;
    patch.push({ id: target, position });
  }
  return patch;
}

const result = (status: Status, detail: string, options: { retryAfterSeconds?: number; auditRecorded?: boolean; lockedRoleIds?: string[] } = {}) =>
  jsonResponse({ status, detail, ...options });

async function retrySeconds(response: Response) {
  const header = Number(response.headers.get('retry-after'));
  if (Number.isFinite(header) && header > 0) return Math.ceil(header);
  const body: unknown = await response.json().catch(() => null);
  return record(body) && typeof body.retry_after === 'number' && Number.isFinite(body.retry_after) && body.retry_after > 0
    ? Math.ceil(body.retry_after) : undefined;
}

async function backoff(response: Response) {
  return result('blocked', 'Discord rate limited the role order request. Wait before rechecking; nothing was retried.',
    { retryAfterSeconds: (await retrySeconds(response)) ?? 60 });
}

export async function handleRoleReorder(request: Request, env: Env, guildId: string, fetcher: FetchLike): Promise<Response> {
  if (request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!snowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const failedVerification = () => errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  if (!verifySameOrigin(request, env)) return failedVerification();
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (!await verifyCsrfHeader(request, auth.session.csrf_token_hash)) return failedVerification();
  let wire: unknown;
  try { wire = await readBounded(request); }
  catch (error) {
    return error instanceof RangeError ? errorResponse(413, 'Role order is too large.', 'ROLE_ORDER_TOO_LARGE')
      : errorResponse(400, 'Invalid role order.', 'INVALID_ROLE_ORDER');
  }
  const plan = parseRoleReorder(wire);
  if (!plan) return errorResponse(400, 'Choose a complete role order without duplicate roles.', 'INVALID_ROLE_ORDER');
  const unavailable = () => errorResponse(503, 'Could not verify the current Discord role hierarchy.', 'ROLE_ORDER_UNAVAILABLE');
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN) || !snowflake(env.DISCORD_CLIENT_ID)) return unavailable();
  const actorId = auth.session.user_id;
  const botId = env.DISCORD_CLIENT_ID;
  const discord = (suffix: string, init?: RequestInit) => fetcher(discordBase + '/guilds/' + guildId + suffix, {
    ...init, redirect: 'manual', signal: AbortSignal.timeout(4000),
    headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, ...(init?.headers ?? {}) },
  });
  const denied = () => errorResponse(403, 'You must own this server or currently have Manage Roles.', 'MANAGE_ROLES_REQUIRED');

  let guildName: string;
  let icon: string | null;
  let roles: DiscordRole[];
  let locked: Set<string>;
  try {
    const viewer = await fetcher(discordBase + '/users/@me', {
      headers: { Authorization: 'Bearer ' + auth.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(4000),
    });
    if (viewer.status === 429) return backoff(viewer);
    const revoked = () => errorResponse(401, 'Discord authorization expired or was revoked. Sign in again.', 'DISCORD_SESSION_REVOKED');
    if ([401, 403].includes(viewer.status)) return revoked();
    if (!viewer.ok) return unavailable();
    const user: unknown = await viewer.json();
    if (!record(user) || user.id !== actorId || user.bot === true) return revoked();

    const guildResponse = await discord('');
    if (guildResponse.status === 429) return backoff(guildResponse);
    if ([403, 404].includes(guildResponse.status)) return denied();
    if (!guildResponse.ok) return unavailable();
    const guild: unknown = await guildResponse.json();
    if (!record(guild) || guild.id !== guildId || !snowflake(guild.owner_id) || typeof guild.name !== 'string' || !guild.name) return unavailable();
    const inventory = sortRoles(guildId, guild.roles);
    if (!inventory) return unavailable();
    roles = inventory;
    guildName = guild.name;
    icon = typeof guild.icon === 'string' ? guild.icon : null;

    let manager: ReturnType<typeof memberScope> = null;
    if (guild.owner_id !== actorId) {
      const actorResponse = await discord('/members/' + actorId);
      if (actorResponse.status === 429) return backoff(actorResponse);
      if ([403, 404].includes(actorResponse.status)) return denied();
      if (!actorResponse.ok) return unavailable();
      manager = memberScope(await actorResponse.json(), actorId, roles);
      if (!manager?.canManage || !manager.highest) return denied();
    }

    const botResponse = await discord('/members/' + botId);
    if (botResponse.status === 429) return backoff(botResponse);
    if (!botResponse.ok) return unavailable();
    const bot = memberScope(await botResponse.json(), botId, roles);
    if (!bot) return unavailable();
    if (!bot.canManage || !bot.highest) return result('blocked', 'Intendant needs Manage Roles and a role above the roles it moves.');

    const counts = new Map<number, number>();
    for (const role of roles) counts.set(role.position, (counts.get(role.position) ?? 0) + 1);
    const botCeiling = bot.highest;
    locked = new Set(roles.filter(role => role.id === guildId || role.managed || Object.keys(role.tags ?? {}).length > 0 ||
      counts.get(role.position)! > 1 || bot.ids.has(role.id) || !isRoleStrictlyLowerThan(role, botCeiling) ||
      manager?.ids.has(role.id) || (manager?.highest && !isRoleStrictlyLowerThan(role, manager.highest))).map(role => role.id));
  } catch {
    return unavailable();
  }

  if (plan.expected.length !== roles.length ||
      plan.expected.some((entry, index) => entry.id !== roles[index].id || entry.position !== roles[index].position)) {
    return result('blocked', 'Discord role order changed. Reload the hierarchy before trying again.');
  }
  const locks = { lockedRoleIds: [...locked] };
  const patch = checkedPatch(plan, roles, locked);
  if (!patch) return result('blocked', 'The plan moves a locked role or crosses a protected position. Reload and revise the plan.', locks);
  if (!patch.length) return result('unchanged', 'Discord already has this role order.', locks);
  if (plan.mode === 'preview') return result('ready', 'The current Discord hierarchy allows these role moves.', locks);

  try { await ensureGuildParentRow(env.DB, guildId, guildName, icon, new Date().toISOString()); }
  catch { return errorResponse(503, 'Could not prepare the audit record. Nothing was changed.', 'ROLE_ORDER_AUDIT_UNAVAILABLE'); }

  let status: Status = 'unknown';
  let detail = 'Discord did not confirm the exact order. Reload roles before trying again.';
  let retryAfterSeconds: number | undefined;
  try {
    const reply = await discord('/roles', { method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Audit-Log-Reason': 'Intendant role reorder' },
      body: JSON.stringify(patch.reverse()),
    });
    if (reply.status === 429) {
      status = 'blocked';
      retryAfterSeconds = (await retrySeconds(reply)) ?? 60;
      detail = 'Discord rate limited the role order request. Nothing was retried.';
    } else if ([400, 401, 403, 404, 409, 422].includes(reply.status)) {
      status = 'blocked';
      detail = 'Discord refused the role order change. Reload the hierarchy and check current permissions.';
    } else if (reply.ok) {
      const after = sortRoles(guildId, await reply.json());
      if (after?.length === plan.orderedIds.length && after.every((role, index) => role.id === plan.orderedIds[index])) {
        status = 'applied';
        detail = 'Discord confirmed the new role order.';
      }
    }
  } catch {
    // Transport or response failure cannot prove Discord did not make the change.
  }

  let auditRecorded = true;
  try {
    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(), guildId, interactionId: null, source: 'dashboard',
      action: 'role.reorder', actorUserId: actorId, actorLabel: auth.session.global_name ?? auth.session.username,
      outcome: status === 'applied' ? 'ok' : status === 'blocked' ? 'denied' : 'unknown',
      summary: status === 'applied' ? 'Discord confirmed the reviewed role order.' : detail,
      detail: { status, positions: patch }, createdAt: new Date().toISOString(),
    });
  } catch { auditRecorded = false; }
  return result(status, detail, { retryAfterSeconds, ...(auditRecorded ? {} : { auditRecorded }) });
}
