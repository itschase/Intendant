import { readSocialAlertMessage } from '../../shared/social-alert-message';
import type { SocialDeliveryMessageDetails, SocialProviderId } from '../../shared/types';
import { DISCORD_PERMISSIONS, fetchDiscordGuildLiveContext, fetchGuildActiveThreads, type FetchLike } from '../lib/discord-api';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { editPublishedDiscordMessage, resolveWorkerAppOrigin } from '../lib/publisher';
import { canViewerSeeChannel, parseRawBits } from '../lib/roles';
import { buildSocialEventVariables, type NormalizedSocialEvent } from '../lib/social-providers';
import { findSavedYouTubeMaxres, preferWideYouTubeThumbnail, resolveWideYouTubeThumbnail } from '../lib/youtube-thumbnail';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

interface EditRow {
  publication_id: string;
  discord_message_id: string;
  channel_id: string;
  channel_name: string;
  thread_id: string | null;
  thread_name: string | null;
  sender_name_snapshot: string;
  sender_avatar_url: string | null;
  payload_snapshot_json: string;
  revision_payload_json: string;
  historical_event_json: string;
  provider: SocialProviderId;
}

function parseObject(json: string) {
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function readHistoricalEvent(row: EditRow) {
  const data = parseObject(row.historical_event_json);
  if (!data || data.provider !== row.provider || typeof data.title !== 'string' ||
      typeof data.url !== 'string' || typeof data.occurredAt !== 'string') return null;
  // Select normalized event values only; no tokens, raw provider payloads, or Discord channel data are exposed.
  const text = (field: string) => typeof data[field] === 'string' ? data[field] : '';
  return {
    provider: row.provider,
    externalSourceId: text('externalSourceId'),
    sourceHandle: text('sourceHandle'),
    externalEventId: text('externalEventId'),
    dedupeKey: text('dedupeKey'),
    eventType: text('eventType'),
    title: data.title,
    summary: text('summary'),
    category: text('category'),
    authorName: text('authorName'),
    authorAvatarUrl: text('authorAvatarUrl'),
    url: data.url,
    thumbnailUrl: text('thumbnailUrl'),
    imageUrl: text('imageUrl'),
    occurredAt: data.occurredAt,
  } satisfies NormalizedSocialEvent;
}

export async function handleSocialDeliveryMessageEdit(
  request: Request,
  env: Env,
  guildId: string,
  deliveryId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  const shouldRefresh = request.method === 'POST';
  const shouldEdit = request.method === 'PATCH' || shouldRefresh;
  if (shouldEdit) {
    if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
    if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
      return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
    }
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const row = await env.DB.prepare(
    "SELECT p.id AS publication_id, p.discord_message_id, p.channel_id, p.channel_name, p.thread_id, p.thread_name, " +
    "p.sender_name_snapshot, p.sender_avatar_url, p.payload_snapshot_json, rev.payload_json AS revision_payload_json, " +
    "e.provider, COALESCE((SELECT e2.normalized_payload_json FROM social_alert_deliveries d2 " +
    "JOIN social_provider_events e2 ON e2.id = d2.provider_event_id " +
    "WHERE d2.guild_id = d.guild_id AND d2.rule_id = d.rule_id AND d2.publication_id = p.id " +
    "AND d2.status IN ('sent','edited') AND e2.provider = e.provider " +
    "ORDER BY d2.created_at DESC, d2.rowid DESC LIMIT 1), e.normalized_payload_json) AS historical_event_json " +
    "FROM social_alert_deliveries d " +
    "JOIN embed_publications p ON p.id = d.publication_id AND p.guild_id = d.guild_id " +
    "JOIN embed_template_revisions rev ON rev.id = p.revision_id AND rev.template_id = p.template_id AND rev.guild_id = p.guild_id " +
    "JOIN social_provider_events e ON e.id = d.provider_event_id " +
    "WHERE d.guild_id = ? AND d.id = ? AND d.status IN ('sent','edited') " +
    "AND p.actor_user_id = 'system_social' AND p.message_mode = 'components_v2' " +
    "AND p.discord_message_id IS NOT NULL AND p.status IN ('sent','edited')",
  ).bind(guildId, deliveryId).first<EditRow>();
  if (!row) return errorResponse(404, 'This sent alert is not available to edit.', 'NOT_FOUND');

  const historicalEvent = readHistoricalEvent(row);
  const snapshot = parseObject(row.payload_snapshot_json);
  const message = readSocialAlertMessage(snapshot?.socialMessage)
    ?? readSocialAlertMessage(parseObject(row.revision_payload_json)?.socialMessage);
  if (!message || !historicalEvent) {
    return errorResponse(409, 'This older alert does not have a saved message layout to edit.', 'MESSAGE_NOT_EDITABLE');
  }

  const viewerUserId = auth.session.user_id;
  const context = await fetchDiscordGuildLiveContext(env, guildId, viewerUserId, authz.guild, fetcher);
  if (!context.guild || !context.channels) {
    return errorResponse(503, 'Could not verify the original Discord destination.', 'DISCORD_API_UNAVAILABLE');
  }
  const channel = context.channels.find((item) => item.id === row.channel_id && [0, 5, 15, 16].includes(item.type));
  const viewerBits = parseRawBits(authz.guild.permissions);
  if (!channel || !canViewerSeeChannel({
    channel, guild: context.guild, viewerMember: context.viewerMember, viewerUserId,
    viewerIsOwnerFromOAuth: authz.guild.owner, viewerGuildPermsFromOAuth: viewerBits,
  })) return errorResponse(403, 'You cannot view the original Discord destination.', 'CHANNEL_ACCESS_DENIED');

  if (row.thread_id) {
    const threads = await fetchGuildActiveThreads(env, guildId, fetcher);
    const thread = threads.find((item) => item.id === row.thread_id && item.parent_id === channel.id);
    const canVerifyPrivateThread = authz.guild.owner || context.guild.owner_id === viewerUserId ||
      (viewerBits & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n;
    if (!thread || ![10, 11, 12].includes(thread.type) || (thread.type === 12 && !canVerifyPrivateThread)) {
      return errorResponse(403, 'Could not verify your access to the original Discord thread.', 'CHANNEL_ACCESS_DENIED');
    }
  }

  if (historicalEvent.provider === 'youtube' && historicalEvent.thumbnailUrl) {
    const payload = snapshot?.discordPayload as { components?: unknown } | undefined;
    historicalEvent.thumbnailUrl = findSavedYouTubeMaxres(payload?.components, historicalEvent.externalEventId)
      ?? preferWideYouTubeThumbnail(
        historicalEvent.externalEventId,
        await resolveWideYouTubeThumbnail(historicalEvent.externalEventId, fetcher),
        historicalEvent.thumbnailUrl,
      );
  }
  const variables = { 'server.id': guildId, 'server.name': authz.guild.name, ...buildSocialEventVariables(historicalEvent) };
  const destinationId = row.thread_id ?? row.channel_id;
  const discordMessageUrl = isValidSnowflake(destinationId) && isValidSnowflake(row.discord_message_id)
    ? `https://discord.com/channels/${guildId}/${destinationId}/${row.discord_message_id}` : undefined;
  const response: SocialDeliveryMessageDetails = {
    deliveryId, message, provider: row.provider, eventTitle: historicalEvent.title,
    channelName: row.thread_name ?? row.channel_name,
    discordMessageUrl,
    previewVariables: variables, senderName: row.sender_name_snapshot, senderAvatarUrl: row.sender_avatar_url,
  };
  if (!shouldEdit) return jsonResponse(response);

  let proposed = message;
  if (!shouldRefresh) {
    let input: unknown;
    try { input = await request.json(); }
    catch { return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON'); }
    const draft = readSocialAlertMessage(input && typeof input === 'object' && 'message' in input ? input.message : null);
    if (!draft) return errorResponse(400, 'Check the alert message settings and accent color.', 'INVALID_ALERT_MESSAGE');
    proposed = draft;
  }

  const result = await editPublishedDiscordMessage({
    env, fetcher, guildId, guildName: authz.guild.name, publicationId: row.publication_id,
    appOrigin: resolveWorkerAppOrigin(request.url, env),
    actorUserId: viewerUserId,
    actorLabel: auth.session.global_name ?? auth.session.username,
    variables,
    socialOverride: {
      message: proposed,
      youtubeThumbnailUrl: row.provider === 'youtube' ? historicalEvent.thumbnailUrl : undefined,
    },
  });
  if (!result.ok) return errorResponse(result.status, result.error, result.code);
  return jsonResponse({ ...response, message: proposed, updatedAt: result.publication.updatedAt });
}

