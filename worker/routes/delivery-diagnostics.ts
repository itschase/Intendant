import type { DeliveryDiagnosticPublication, DeliveryDiagnosticsResponse } from '../../shared/delivery-diagnostics';
import { getSocialProviderCapabilities } from '../lib/social-providers';
import { isStudioScheduleDeliveryEnabled } from '../lib/studio-schedule-delivery';
import { readAnnouncementDeliveryStatus } from '../lib/announcement-delivery-status';
import type { FetchLike } from '../lib/discord-api';
import { errorResponse, isValidSnowflake, jsonResponse } from '../lib/http';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

export async function handleDeliveryDiagnostics(request: Request, env: Env, guildId: string, fetcher: FetchLike = fetch): Promise<Response> {
  if (request.method !== 'GET') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to view delivery diagnostics.', 'UNAUTHENTICATED');
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (access.guild.id !== guildId) return errorResponse(403, 'Access to this server could not be verified.', 'GUILD_ACCESS_DENIED');
  // The materialized, indexed latest slice limits work before checking provenance.
  // Do not load templates, draft bodies, webhook records or publication snapshots.
  const [publishing, intake] = await Promise.all([
    env.DB.prepare("WITH recent AS MATERIALIZED (SELECT id, status, channel_name AS channelName, channel_id AS channelId, thread_id AS threadId, " +
      "discord_message_id AS discordMessageId, is_test AS isTest, created_at AS createdAt, template_id, actor_user_id " +
      "FROM embed_publications INDEXED BY idx_embed_pub_guild WHERE guild_id = ? ORDER BY created_at DESC LIMIT 12) " +
      "SELECT id, status, channelName, channelId, threadId, discordMessageId, isTest, createdAt FROM recent " +
      "WHERE template_id NOT GLOB 'alert_tpl_*' AND actor_user_id <> 'system_social' ORDER BY createdAt DESC LIMIT 5")
      .bind(guildId).all<Omit<DeliveryDiagnosticPublication, 'isTest'> & { isTest: number }>(),
    access.reason === 'owner' && access.guild.owner
      ? env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?').bind(guildId).first<{ enabled: number }>()
      : Promise.resolve(undefined),
  ]);
  const response: DeliveryDiagnosticsResponse = {
    guildId,
    announcements: intake !== undefined ? readAnnouncementDeliveryStatus(env, guildId, intake?.enabled === 1) : null,
    providers: getSocialProviderCapabilities(env).map(({ label, ready, transport }) => ({
      label, state: !ready ? 'setup-required'
        : transport === 'rss_poll' || transport === 'rest_poll' ? 'manual-poll-available' : 'connection-unverified',
    })),
    studio: {
      scheduleConfigured: isStudioScheduleDeliveryEnabled(env),
      publications: publishing.results.map(row => ({ ...row, isTest: row.isTest === 1 })),
    },
  };
  return jsonResponse(response);
}
