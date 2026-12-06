import { evaluateCommunityRoleChange } from '../lib/community-role-policy';
import type { AutoRoleDiscord } from '../lib/community-auto-roles';
import type { FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { forgetPersistentRole, listPersistentRoles, maxPersistentRoleDays, rememberPersistentRole } from '../lib/persistent-role-enrollments';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

export async function handlePersistentRoles(request: Request, env: Env, guildId: string,
  fetcher: FetchLike, discord: AutoRoleDiscord, now = Date.now()): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (!access.guild.owner) return errorResponse(403, 'Only the server owner can manage Persistent Roles.', 'OWNER_REQUIRED');
  if (request.method === 'GET') {
    const after = new URL(request.url).searchParams.get('after');
    const cursor: [string, string] = ['', ''];
    if (after !== null) {
      const parts = after.split(':');
      if (parts.length !== 2 || !parts.every(isValidSnowflake)) return errorResponse(400, 'Invalid page cursor.', 'INVALID_CURSOR');
      [cursor[0], cursor[1]] = parts;
    }
    const intake = await env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id=?').bind(guildId).first<number>('enabled');
    const page = await listPersistentRoles(env.DB, guildId, cursor);
    const recent = await env.DB.prepare(`SELECT member_id,role_id,status,created_at,readback FROM community_auto_role_receipts
      WHERE guild_id=? AND source='persistent' ORDER BY created_at DESC LIMIT 5`).bind(guildId).all();
    return jsonResponse({ ...page, recent: recent.results, maxDays: maxPersistentRoleDays, active: env.COMMUNITY_PERSISTENT_ROLES_ENABLED === 'true' && intake === 1 });
  }
  if (request.method !== 'PUT' && request.method !== 'DELETE') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!verifySameOrigin(request, env) || !await verifyCsrfHeader(request, auth.session.csrf_token_hash)) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const body = await request.json().catch(() => null) as { memberId?: unknown; roleId?: unknown; days?: unknown } | null;
  const memberId = body?.memberId;
  const roleId = body?.roleId;
  if (typeof memberId !== 'string' || !isValidSnowflake(memberId) || typeof roleId !== 'string' || !isValidSnowflake(roleId)) {
    return errorResponse(400, 'Enter a Discord member ID and choose a role.', 'INVALID_ENROLLMENT');
  }
  if (request.method === 'DELETE') {
    await forgetPersistentRole(env.DB, guildId, memberId, roleId);
    return new Response(null, { status: 204 });
  }
  const days = body?.days;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > maxPersistentRoleDays) {
    return errorResponse(400, 'Choose an expiration between 1 and 90 days.', 'INVALID_EXPIRATION');
  }
  const context = await discord.load(guildId, memberId);
  const member = context?.member;
  const joinedAt = Date.parse(member?.joined_at ?? '');
  if (!context || context.guild.id !== guildId || context.guild.owner_id !== auth.session.user_id ||
      !member || member.user?.id !== memberId || member.user.bot === true || member.pending !== false ||
      !Number.isSafeInteger(joinedAt) || joinedAt <= 0 || joinedAt > now) {
    return errorResponse(409, 'Could not verify a screened member in this server.', 'MEMBER_UNVERIFIED');
  }
  if (!member.roles.includes(roleId) || !evaluateCommunityRoleChange({
    ...context, roleId, configuredRoleIds: new Set([roleId]), protectedRoleIds: new Set(), ownedRoleIds: new Set(), operation: 'add',
  }).ok) return errorResponse(400, 'Choose an ordinary role this member already has, below the bot and without special channel permissions.', 'UNSAFE_PERSISTENT_ROLE');
  await ensureGuildParentRow(env.DB, guildId, access.guild.name, access.guild.icon ?? null, new Date(now).toISOString());
  if (!await rememberPersistentRole(env.DB, { guildId, memberId, roleId, ownerId: auth.session.user_id, joinedAt, days, now })) {
    return errorResponse(409, 'A newer ban event blocks this enrollment.', 'MEMBER_BANNED');
  }
  return new Response(null, { status: 204 });
}
