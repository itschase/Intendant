import { evaluateCommunityRoleChange } from '../lib/community-role-policy';
import { fetchDiscordGuildLiveContext, type FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { fetchReactionMessage, ownedReactionMessage, reactionRoleParams, type ReactionRoleRule } from '../lib/reaction-roles';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

export async function handleReactionRoles(request: Request, env: Env, guildId: string, fetcher: FetchLike, now = Date.now()) {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (!access.guild.owner) return errorResponse(403, 'Only the server owner can manage Reaction Roles.', 'OWNER_REQUIRED');
  if (request.method === 'GET') {
    const next = new URL(request.url).searchParams.get('after');
    let cursor: string[] = ['', '', ''];
    if (next !== null) {
      try { cursor = next.length <= 110 ? JSON.parse(next) : []; } catch { cursor = []; }
      if (!Array.isArray(cursor) || cursor.length !== 3 || !cursor.every(v => typeof v === 'string') ||
          !cursor.slice(0, 2).every(isValidSnowflake) || cursor[2].length > 50) return errorResponse(400, 'Invalid page cursor.', 'INVALID_CURSOR');
    }
    const { results } = await env.DB.prepare(`SELECT channel_id, message_id, emoji_key, role_id FROM reaction_role_rules
      WHERE guild_id=? AND (channel_id,message_id,emoji_key)>(?,?,?) ORDER BY channel_id,message_id,emoji_key LIMIT 26`)
      .bind(guildId, ...cursor).all<Pick<ReactionRoleRule, 'channel_id' | 'message_id' | 'emoji_key' | 'role_id'>>();
    const rules = results.slice(0, 25);
    const last = rules.at(-1);
    const intake = await env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id=?').bind(guildId).first<number>('enabled');
    return jsonResponse({ rules, nextCursor: results.length > 25 && last ? JSON.stringify([last.channel_id, last.message_id, last.emoji_key]) : null,
      active: env.COMMUNITY_REACTION_ROLES_ENABLED === 'true' && intake === 1 });
  }
  if (request.method !== 'PUT' && request.method !== 'DELETE') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!verifySameOrigin(request, env) || !await verifyCsrfHeader(request, auth.session.csrf_token_hash)) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const params = reactionRoleParams(await request.json().catch(() => null));
  if (!params) return errorResponse(400, 'Enter a channel ID, message ID, and an emoji or custom emoji ID.', 'INVALID_REACTION_RULE');
  if (request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM reaction_role_rules WHERE guild_id=? AND channel_id=? AND message_id=? AND emoji_key=?')
      .bind(guildId, params.channelId, params.messageId, params.key).run();
    return new Response(null, { status: 204 });
  }
  if (!params.roleId) return errorResponse(400, 'Choose a participation role.', 'INVALID_ROLE');
  const context = await fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher);
  const channel = context.channels?.find(ch => ch.id === params.channelId);
  if (context.guild?.id !== guildId || context.guild.owner_id !== auth.session.user_id || !env.DISCORD_CLIENT_ID ||
      context.botMember?.user?.id !== env.DISCORD_CLIENT_ID || !channel || ![0, 5].includes(channel.type)) {
    return errorResponse(400, 'Choose a text or announcement channel in this server.', 'INVALID_REACTION_CHANNEL');
  }
  if (!evaluateCommunityRoleChange({ guild: context.guild, channels: context.channels, bot: context.botMember,
    member: { user: { id: '0', username: 'Preview' }, roles: [] }, roleId: params.roleId,
    configuredRoleIds: new Set([params.roleId]), protectedRoleIds: new Set(), ownedRoleIds: new Set(), operation: 'add',
  }).ok) return errorResponse(400, 'Choose an ordinary role below Intendant without special channel permissions.', 'UNSAFE_REACTION_ROLE');
  const message = await fetchReactionMessage(env, fetcher, params.channelId, params.messageId);
  if (!ownedReactionMessage(message, env.DISCORD_CLIENT_ID, params.channelId, params.messageId)) {
    return errorResponse(409, 'Use an existing message posted by Intendant in the selected channel.', 'REACTION_MESSAGE_UNVERIFIED');
  }
  await ensureGuildParentRow(env.DB, guildId, access.guild.name, access.guild.icon ?? null, new Date(now).toISOString());
  await env.DB.prepare(`INSERT INTO reaction_role_rules
    (guild_id,channel_id,message_id,emoji_key,role_id,revision,enabled_since,updated_by) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(guild_id,channel_id,message_id,emoji_key) DO UPDATE SET role_id=excluded.role_id, revision=excluded.revision,
      enabled_since=excluded.enabled_since, updated_by=excluded.updated_by`)
    .bind(guildId, params.channelId, params.messageId, params.key, params.roleId, crypto.randomUUID(), now, auth.session.user_id).run();
  return new Response(null, { status: 204 });
}
