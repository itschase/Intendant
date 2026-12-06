import { evaluateCommunityRoleChange } from '../lib/community-role-policy';
import { listAutoRoles, previewAutoRole, setAutoRole, type AutoRoleDiscord } from '../lib/community-auto-roles';
import { fetchDiscordGuildLiveContext, type FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

/** Mount only with an adapter that reads current Discord state; all writes remain opt-in. */
export async function handleCommunityAutoRoles(request: Request, env: Env, guildId: string,
  fetcher: FetchLike, discord: AutoRoleDiscord, now = Date.now()): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (!access.guild.owner) return errorResponse(403, 'Only the server owner can manage Auto Roles.', 'OWNER_REQUIRED');
  if (request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    const memberId = params.get('memberId');
    if (memberId !== null) {
      if (!isValidSnowflake(memberId)) return errorResponse(400, 'Invalid member ID.', 'INVALID_MEMBER_ID');
      const roleId = params.get('roleId');
      if (!roleId || !isValidSnowflake(roleId)) return errorResponse(400, 'Choose a saved role.', 'INVALID_ROLE_ID');
      return jsonResponse(await previewAutoRole(env.DB, discord, guildId, memberId, roleId));
    }
    const intake = await env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?')
      .bind(guildId).first<number>('enabled');
    const recent = await env.DB.prepare(`SELECT role_id, status, created_at, readback FROM community_auto_role_receipts
      WHERE guild_id = ? AND source='auto' ORDER BY created_at DESC LIMIT 5`).bind(guildId).all();
    return jsonResponse({ rules: await listAutoRoles(env.DB, guildId), recent: recent.results,
      active: env.COMMUNITY_AUTO_ROLES_ENABLED === 'true' && intake === 1 });
  }
  if (request.method !== 'PATCH') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!verifySameOrigin(request, env) || !await verifyCsrfHeader(request, auth.session.csrf_token_hash)) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || !('roleId' in body) || typeof body.roleId !== 'string' ||
      !isValidSnowflake(body.roleId) || !('enabled' in body) || typeof body.enabled !== 'boolean') {
    return errorResponse(400, 'Choose a role and whether Auto Roles is enabled.', 'INVALID_AUTO_ROLE_SETTINGS');
  }
  if (body.enabled) {
    const context = await fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher);
    if (context.guild?.id !== guildId || context.guild.owner_id !== auth.session.user_id || !context.botMember || !context.channels) {
      return errorResponse(503, 'Could not confirm the current owner and role inventory.', 'ROLE_CONTEXT_UNAVAILABLE');
    }
    // Model a member with no assigned roles for this configuration check. Delivery verifies the actual member.
    const decision = evaluateCommunityRoleChange({
      guild: context.guild, channels: context.channels, bot: context.botMember,
      member: { user: { id: '0', username: 'Preview' }, roles: [] },
      roleId: body.roleId, configuredRoleIds: new Set([body.roleId]), protectedRoleIds: new Set(), ownedRoleIds: new Set(), operation: 'add',
    });
    if (!decision.ok) return errorResponse(400, 'Choose an ordinary role below the bot without channel-specific permissions.', 'AUTO_ROLE_UNSAFE');
  }
  await ensureGuildParentRow(env.DB, guildId, access.guild.name, access.guild.icon ?? null, new Date(now).toISOString());
  await setAutoRole(env.DB, guildId, body.roleId, body.enabled, auth.session.user_id, now);
  return jsonResponse({ rules: await listAutoRoles(env.DB, guildId) });
}
