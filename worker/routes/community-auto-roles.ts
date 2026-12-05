import { getAutoRole, previewAutoRole, setAutoRole, type AutoRoleDiscord } from '../lib/community-auto-roles';
import type { FetchLike } from '../lib/discord-api';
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
    const memberId = new URL(request.url).searchParams.get('memberId');
    if (memberId !== null) {
      if (!isValidSnowflake(memberId)) return errorResponse(400, 'Invalid member ID.', 'INVALID_MEMBER_ID');
      return jsonResponse(await previewAutoRole(env.DB, discord, guildId, memberId));
    }
    return jsonResponse({ settings: await getAutoRole(env.DB, guildId), manualRoleProtection: 'Disabling or changing Auto Roles never removes existing roles.' });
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
  await ensureGuildParentRow(env.DB, guildId, access.guild.name, access.guild.icon ?? null, new Date(now).toISOString());
  await setAutoRole(env.DB, guildId, body.roleId, body.enabled, auth.session.user_id, now);
  return jsonResponse({ settings: await getAutoRole(env.DB, guildId), manualRoleProtection: 'Existing assignments are never removed.' });
}
