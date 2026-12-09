import { fetchDiscordGuildLiveContext, type FetchLike } from '../lib/discord-api';
import { errorResponse, isValidSnowflake, jsonResponse } from '../lib/http';
import { buildDestinationChannelsForViewer } from '../lib/publisher';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

export async function listDiscordDestinations(
  env: Env, guildId: string, userId: string, guild: NonNullable<Parameters<typeof fetchDiscordGuildLiveContext>[3]>, fetcher: FetchLike,
): Promise<Response> {
  const context = await fetchDiscordGuildLiveContext(env, guildId, userId, guild, fetcher);
  if (context.status !== 'ok' || !context.guild || !context.channels || !context.botMember) {
    return errorResponse(503, 'Could not verify Discord channels.', 'DISCORD_API_UNAVAILABLE');
  }
  const destinations = buildDestinationChannelsForViewer({
    guild: context.guild, botMember: context.botMember, channels: context.channels, threads: [],
    viewerUserId: userId, viewerGuild: guild, viewerMember: context.viewerMember,
  }).filter(channel => channel.botCanSend);
  return jsonResponse({ destinations });
}

export async function handleDiscordDestinations(request: Request, env: Env, guildId: string, fetcher: FetchLike): Promise<Response> {
  if (request.method !== 'GET') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;
  return listDiscordDestinations(env, guildId, auth.session.user_id, authz.guild, fetcher);
}
