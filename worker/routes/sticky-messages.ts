import { fetchDiscordGuildLiveContext, type FetchLike } from '../lib/discord-api';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { buildDestinationChannelsForViewer } from '../lib/publisher';
import { readRoleOperationJson } from '../lib/discord-role-operation';
import { maxStickyChannels, reconcileStickyMessage, stickyClaimTimeoutMs, type StickyMessageRow } from '../lib/sticky-messages';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const bad = () => errorResponse(400, 'Check the channel, notice and refresh interval.', 'INVALID_STICKY_SETTINGS');

export async function handleStickyMessages(request: Request, env: Env, guildId: string, fetcher: FetchLike, now = Date.now()) {
  if (!isValidSnowflake(guildId)) return bad();
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to manage channel notices.', 'UNAUTHENTICATED');
  if (request.method === 'POST' && (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash)))) {
    return errorResponse(403, 'Refresh and try again.', 'CSRF_INVALID');
  }
  const viewer = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!viewer.ok) return viewer.response;
  if (viewer.reason !== 'owner' && viewer.reason !== 'administrator') {
    return errorResponse(403, 'Discord Administrator is required to manage sticky messages.', 'STICKY_ADMIN_REQUIRED');
  }
  if (env.COMMUNITY_STICKY_MESSAGES_ENABLED !== 'true') {
    return jsonResponse({ available: false, settings: [] });
  }
  if (request.method === 'POST') {
    let item: Record<string, unknown>;
    try {
      const wire = await readRoleOperationJson(request, 8192);
      if (!wire || typeof wire !== 'object' || Array.isArray(wire)) return bad();
      item = wire as Record<string, unknown>;
    } catch { return bad(); }
    if (item.action === 'reconcile') {
        if (typeof item.channelId !== 'string' || !isValidSnowflake(item.channelId) ||
          (item.candidateId !== null && (typeof item.candidateId !== 'string' || !isValidSnowflake(item.candidateId)))) return bad();
        if (!await reconcileStickyMessage(env, guildId, item.channelId, item.candidateId, now, fetcher)) {
          return errorResponse(409, 'Discord did not verify that receipt. No notice was moved or posted.', 'STICKY_RECONCILIATION_UNCONFIRMED');
        }
      } else {
      if (typeof item.channelId !== 'string' || !isValidSnowflake(item.channelId) || typeof item.content !== 'string' ||
        !item.content.trim() || item.content.length > 1800 || typeof item.enabled !== 'boolean' ||
        typeof item.intervalSeconds !== 'number' || !Number.isInteger(item.intervalSeconds) ||
        item.intervalSeconds < 60 || item.intervalSeconds > 3600) return bad();
      const { channelId, content, enabled, intervalSeconds } = item;
      if (enabled) {
        const context = await fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, viewer.guild, fetcher);
        if (context.status !== 'ok' || !context.guild || !context.channels) {
          return errorResponse(503, 'Discord could not verify this channel.', 'STICKY_CHANNEL_UNVERIFIED');
        }
        const destinations = buildDestinationChannelsForViewer({ guild: context.guild, botMember: context.botMember,
          channels: context.channels, threads: [], viewerUserId: auth.session.user_id, viewerGuild: viewer.guild,
          viewerMember: context.viewerMember });
        if (!destinations.some(channel => channel.id === channelId && channel.botCanSend)) {
          return errorResponse(403, 'Choose a channel Intendant can post to in this server.', 'STICKY_CHANNEL_UNVERIFIED');
        }
        await ensureGuildParentRow(env.DB, guildId, viewer.guild.name, viewer.guild.icon, new Date(now).toISOString());
      }
      const saved = enabled ? await env.DB.prepare(`INSERT INTO sticky_messages
        (guild_id, channel_id, content, interval_ms, enabled, updated_at)
        SELECT ?1, ?2, ?3, ?4, 1, ?5
        WHERE EXISTS (SELECT 1 FROM sticky_messages WHERE guild_id = ?1 AND channel_id = ?2)
          OR (SELECT count(*) FROM sticky_messages WHERE guild_id = ?1) < ?6
        ON CONFLICT(guild_id, channel_id) DO UPDATE SET content = excluded.content, interval_ms = excluded.interval_ms,
          enabled = 1, updated_at = excluded.updated_at, revision = revision + 1
        WHERE state = 'idle'`).bind(guildId, channelId, content.trim(), intervalSeconds * 1000, now, maxStickyChannels).run()
        : await env.DB.prepare(`UPDATE sticky_messages SET enabled = 0, updated_at = ?3,
            content = CASE WHEN state = 'idle' THEN ?4 ELSE content END,
            interval_ms = CASE WHEN state = 'idle' THEN ?5 ELSE interval_ms END
          WHERE guild_id = ?1 AND channel_id = ?2 AND (state <> 'posting' OR last_attempt_at <= ?6)`).bind(guildId, channelId, now, content.trim(), intervalSeconds * 1000, now - stickyClaimTimeoutMs).run();
      if (!saved.meta.changes) {
        return errorResponse(409, 'This notice is still processing, needs reconciliation, or the server reached its channel limit.', 'STICKY_SETTINGS_CONFLICT');
      }
    }
  }
  const rows = await env.DB.prepare(`SELECT channel_id,content,interval_ms,enabled,updated_at,revision,last_attempt_at,state,last_message_id,old_message_id
    FROM sticky_messages WHERE guild_id = ? ORDER BY channel_id LIMIT ?`).bind(guildId, maxStickyChannels).all<StickyMessageRow>();
  return jsonResponse({ available: true, settings: rows.results.map(row => ({
    channelId: row.channel_id, content: row.content, intervalSeconds: row.interval_ms / 1000,
    enabled: row.enabled === 1, state: row.state === 'posting' && row.last_attempt_at <= now - stickyClaimTimeoutMs ? 'uncertain' : row.state,
    lastMessageId: row.last_message_id, previousMessageId: row.old_message_id,
  })) });
}
