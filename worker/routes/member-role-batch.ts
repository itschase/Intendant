import { hasNeutralAutoRolePermissions } from '../../shared/auto-role-permissions';
import { MAX_MEMBER_ROLE_BATCH, type MemberRoleBatchRequest, type MemberRoleBatchResult, type MemberRoleBatchRow } from '../../shared/member-role-batch';
import { constantTimeEqual, sha256Hex } from '../lib/crypto';
import { insertAuditEventIdempotent } from '../lib/db';
import type { FetchLike } from '../lib/discord-api';
import { memberScope, readRoleOperationJson, retrySeconds, sortRoles } from '../lib/discord-role-operation';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isConfiguredValue, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { isRoleStrictlyLowerThan } from '../lib/roles';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';

const base = 'https://discord.com/api/v10';
const reviewLifetime = 5 * 60_000;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const snowflake = (value: unknown): value is string => typeof value === 'string' && isValidSnowflake(value);
const reviewPattern = /^\d{13}\.[a-f0-9]{64}$/;

export function parseMemberRoleBatch(value: unknown): MemberRoleBatchRequest | null {
  if (!record(value) || !snowflake(value.roleId) || (value.operation !== 'add' && value.operation !== 'remove') ||
      !Array.isArray(value.memberIds) || value.memberIds.length === 0 || value.memberIds.length > MAX_MEMBER_ROLE_BATCH ||
      !value.memberIds.every(snowflake) || new Set(value.memberIds).size !== value.memberIds.length) return null;
  const plan = { roleId: value.roleId, memberIds: value.memberIds, operation: value.operation } as const;
  if (value.mode === 'preview' && Object.keys(value).length === 4) return { ...plan, mode: 'preview' };
  if (value.mode === 'apply' && Object.keys(value).length === 5 &&
      typeof value.review === 'string' && reviewPattern.test(value.review)) return { ...plan, mode: 'apply', review: value.review };
  return null;
}

function noChannelOverrides(raw: unknown, roleId: string) {
  if (!Array.isArray(raw) || raw.length > 500) return false;
  let checked = 0;
  for (const channel of raw) {
    if (!record(channel) || !snowflake(channel.id) || !Array.isArray(channel.permission_overwrites)) return false;
    checked += channel.permission_overwrites.length;
    if (checked > 12_000) return false;
    for (const entry of channel.permission_overwrites) {
      if (!record(entry) || !snowflake(entry.id)) return false;
      if (entry.id === roleId && (entry.type !== 0 || typeof entry.allow !== 'string' || !/^0+$/.test(entry.allow) ||
          typeof entry.deny !== 'string' || !/^0+$/.test(entry.deny))) return false;
    }
  }
  return true;
}

function outcome(rows: MemberRoleBatchRow[], detail: string, extra: Partial<MemberRoleBatchResult> = {}) {
  return jsonResponse({ rows, detail, ...extra } satisfies MemberRoleBatchResult);
}

export async function handleMemberRoleBatch(request: Request, env: Env, guildId: string, fetcher: FetchLike) {
  if (request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!snowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const rejected = () => errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  if (!verifySameOrigin(request, env)) return rejected();
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (!await verifyCsrfHeader(request, auth.session.csrf_token_hash)) return rejected();
  let batch: MemberRoleBatchRequest | null;
  try { batch = parseMemberRoleBatch(await readRoleOperationJson(request, 2048)); }
  catch (err) { return errorResponse(err instanceof RangeError ? 413 : 400, 'Invalid role membership request.', 'INVALID_MEMBER_ROLE_BATCH'); }
  if (!batch) return errorResponse(400, 'Select one role and up to ten distinct members.', 'INVALID_MEMBER_ROLE_BATCH');
  const unavailable = () => errorResponse(503, 'Could not check the current Discord permissions. Nothing was changed.', 'MEMBER_ROLE_UNAVAILABLE');
  if (!snowflake(env.DISCORD_CLIENT_ID) || !isConfiguredValue(env.DISCORD_BOT_TOKEN)) return unavailable();

  const actorId = auth.session.user_id;
  const botId = env.DISCORD_CLIENT_ID;
  const { roleId, operation, memberIds } = batch;
  const pending = (detail: string, status: MemberRoleBatchRow['status'] = 'not_attempted') => memberIds.map(id => ({ id, status, detail }));
  const limited = async (response: Response) => outcome(pending('Not checked.'), 'Discord asked us to wait. Nothing was changed.', {
    retryAfterSeconds: (await retrySeconds(response)) ?? 60,
  });
  const deny = () => errorResponse(403, 'You must own this server or have Manage Roles.', 'MANAGE_ROLES_REQUIRED');
  // Bound the whole request as well as each provider call. Never resume a partially executed batch.
  const deadline = Date.now() + 16_000;
  const options = () => ({ redirect: 'manual' as const, signal: AbortSignal.timeout(Math.min(3500, Math.max(1, deadline - Date.now()))) });
  const discord = (suffix: string, method = 'GET') => fetcher(base + '/guilds/' + guildId + suffix, {
    ...options(), method,
    headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, ...(method === 'GET' ? {} : { 'X-Audit-Log-Reason': 'Intendant reviewed member role batch' }) },
  });
  const rows: MemberRoleBatchRow[] = [];
  let roleName: string;
  let guildName: string;
  let icon: string | null;
  let fingerprintInput: string;
  try {
    const viewer = await fetcher(base + '/users/@me', { ...options(), headers: { Authorization: 'Bearer ' + auth.accessToken } });
    if (viewer.status === 429) return limited(viewer);
    if (viewer.status === 401 || viewer.status === 403) return errorResponse(401, 'Sign in to Discord again.', 'DISCORD_SESSION_REVOKED');
    if (!viewer.ok) return unavailable();
    const identity: unknown = await viewer.json();
    if (!record(identity) || identity.id !== actorId || identity.bot === true) return deny();

    const guildResponse = await discord('');
    if (guildResponse.status === 429) return limited(guildResponse);
    if (guildResponse.status === 403 || guildResponse.status === 404) return deny();
    if (!guildResponse.ok) return unavailable();
    const guild: unknown = await guildResponse.json();
    if (!record(guild) || guild.id !== guildId || !snowflake(guild.owner_id) || typeof guild.name !== 'string') return unavailable();
    const roles = sortRoles(guildId, guild.roles);
    if (!roles) return unavailable();
    guildName = guild.name;
    icon = typeof guild.icon === 'string' ? guild.icon : null;

    let manager: ReturnType<typeof memberScope> = null;
    if (guild.owner_id !== actorId) {
      const current = await discord('/members/' + actorId);
      if (current.status === 429) return limited(current);
      if (current.status === 403 || current.status === 404) return deny();
      if (!current.ok) return unavailable();
      manager = memberScope(await current.json(), actorId, roles);
      if (!manager?.highest || !manager.canManage) return deny();
    }
    const botResponse = await discord('/members/' + botId);
    if (botResponse.status === 429) return limited(botResponse);
    if (!botResponse.ok) return unavailable();
    const bot = memberScope(await botResponse.json(), botId, roles);
    if (!bot?.highest || !bot.canManage) {
      return outcome(pending('Intendant lacks Manage Roles or a higher role.', 'blocked'), 'Check Intendant’s role in Discord.');
    }
    const role = roles.find(candidate => candidate.id === roleId);
    if (!role || roleId === guildId || role.managed || Object.keys(role.tags ?? {}).length > 0 || bot.ids.has(roleId) ||
        !isRoleStrictlyLowerThan(role, bot.highest) || manager?.ids.has(roleId) ||
        (manager?.highest && !isRoleStrictlyLowerThan(role, manager.highest)) ||
        !hasNeutralAutoRolePermissions(role.permissions, roles[roles.length - 1].permissions)) {
      return outcome(pending('Role is protected, grants extra permissions, or is above your limit.', 'blocked'), 'Choose an ordinary role below both role limits.');
    }
    roleName = role.name;
    const channels = await discord('/channels');
    if (channels.status === 429) return limited(channels);
    if (!channels.ok) return unavailable();
    if (!noChannelOverrides(await readRoleOperationJson(channels, 800_000), roleId)) {
      return outcome(pending('Role channel permissions are set or could not be checked.', 'blocked'), 'Choose a role without channel overrides.');
    }
    const snapshot: unknown[] = [guild.owner_id, roleId, roleName, role.permissions, role.position, bot.highest.id, bot.highest.position,
      manager?.highest?.id, manager?.highest?.position, operation];
    for (const id of memberIds) {
      if (id === actorId || id === botId || id === guild.owner_id) {
        rows.push({ id, status: 'blocked', detail: 'This member is protected.' });
        continue;
      }
      if (Date.now() >= deadline) return unavailable();
      const memberResponse = await discord('/members/' + id);
      if (memberResponse.status === 429) return limited(memberResponse);
      if (memberResponse.status === 404) {
        rows.push({ id, status: 'blocked', detail: 'Member is no longer in this server.' });
        continue;
      }
      if (!memberResponse.ok) return unavailable();
      const raw: unknown = await memberResponse.json();
      const member = memberScope(raw, id, roles);
      if (!member || !record(raw) || !record(raw.user) || raw.user.bot === true ||
          (member.highest && (!isRoleStrictlyLowerThan(member.highest, bot.highest) ||
            (manager?.highest && !isRoleStrictlyLowerThan(member.highest, manager.highest))))) {
        rows.push({ id, status: 'blocked', detail: 'Member is a bot, in screening, unverified, or above a role limit.' });
        continue;
      }
      const assigned = member.ids.has(roleId);
      const changes = operation === 'add' ? !assigned : assigned;
      snapshot.push([id, assigned, [...member.ids].sort(), member.highest?.position]);
      rows.push({ id, status: changes ? 'ready' : 'unchanged', detail: assigned ? 'Has this role.' : 'Does not have this role.' });
    }
    fingerprintInput = JSON.stringify([auth.session.csrf_token_hash, guildId, actorId, memberIds, snapshot]);
  } catch { return unavailable(); }

  if (rows.some(row => row.status === 'blocked')) {
    return outcome(rows, 'Remove the blocked members and preview again.', { roleName });
  }
  if (!rows.some(row => row.status === 'ready')) {
    return outcome(rows, 'Nobody needs this role change.', { roleName });
  }
  const issuedAt = batch.mode === 'preview' ? Date.now() : Number(batch.review.split('.')[0]);
  const review = String(issuedAt) + '.' + await sha256Hex(fingerprintInput + ':' + issuedAt);
  if (batch.mode === 'preview') return outcome(rows, 'Review the members before applying.', { review, roleName });
  if (issuedAt > Date.now() || Date.now() - issuedAt > reviewLifetime || !constantTimeEqual(review, batch.review)) {
    return outcome(pending('Not changed.'), 'The preview expired or Discord changed. Preview again.', { roleName });
  }
  try { await ensureGuildParentRow(env.DB, guildId, guildName, icon, new Date().toISOString()); }
  catch { return unavailable(); }

  let wait: number | undefined;
  let stopped = false;
  for (const row of rows) {
    if (row.status !== 'ready') continue;
    if (stopped || Date.now() >= deadline) {
      row.status = 'not_attempted';
      row.detail = 'Not sent to Discord.';
      continue;
    }
    try {
      const reply = await discord('/members/' + row.id + '/roles/' + roleId, operation === 'add' ? 'PUT' : 'DELETE');
      if (reply.status === 204) {
        row.status = 'applied';
        row.detail = operation === 'add' ? 'Role added.' : 'Role removed.';
        continue;
      }
      if (reply.status === 429) wait = (await retrySeconds(reply)) ?? 60;
      row.status = [400, 401, 403, 404, 409, 422, 429].includes(reply.status) ? 'blocked' : 'unknown';
      row.detail = wait ? 'Discord rate limited this request.' : row.status === 'blocked' ? 'Discord refused this change.' : 'Discord did not confirm this change.';
    } catch {
      row.status = 'unknown';
      row.detail = 'Discord did not confirm this change.';
    }
    stopped = true;
  }
  const complete = rows.every(row => row.status === 'applied' || row.status === 'unchanged');
  let auditRecorded = true;
  try {
    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(), guildId, interactionId: null, source: 'dashboard',
      action: 'role.membership_batch', actorUserId: actorId, actorLabel: auth.session.global_name ?? auth.session.username,
      outcome: complete ? 'ok' : rows.some(row => row.status === 'unknown' || row.status === 'applied') ? 'unknown' : 'denied',
      summary: complete ? 'Discord confirmed the reviewed role changes.' : 'Member role batch stopped before completion.',
      detail: { roleId, operation, rows: rows.map(({ id, status }) => ({ id, status })) }, createdAt: new Date().toISOString(),
    });
  } catch { auditRecorded = false; }
  return outcome(rows, complete ? 'Discord confirmed the role changes.' : 'Batch stopped. Check the results before trying again.',
    { roleName, retryAfterSeconds: wait, ...(auditRecorded ? {} : { auditRecorded }) });
}
