import { isNetworkLogKind, networkLogLabels, type NetworkLogKind, type NetworkLogSetting } from '../../shared/network-event-logging';
import { evaluateUserGuildAuthority, fetchDiscordGuildLiveContext, type FetchLike } from '../lib/discord-api';
import { readRoleOperationJson } from '../lib/discord-role-operation';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { isPrivateNetworkLogChannel } from '../lib/network-event-logging';
import { createServerPermissionCheck, serverPermissionResponse } from '../lib/server-permission-lock';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

export type NetworkLogChange = { kind: NetworkLogKind; destination: null | { guildId: string; channelId: string } };
type Link = { owner_guild_id: string; peer_guild_id: string };
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function parseNetworkLogChange(input: unknown): NetworkLogChange | null {
  if (!object(input) || !isNetworkLogKind(input.kind)) return null;
  if (input.destination === null) return { kind: input.kind, destination: null };
  if (!object(input.destination) || typeof input.destination.guildId !== 'string' || !isValidSnowflake(input.destination.guildId) ||
      typeof input.destination.channelId !== 'string' || !isValidSnowflake(input.destination.channelId)) return null;
  return { kind: input.kind, destination: { guildId: input.destination.guildId, channelId: input.destination.channelId } };
}

export async function handleNetworkEventLogging(request: Request, env: Env, guildId: string, fetcher: FetchLike = fetch) {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server.', 'INVALID_GUILD_ID');
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  const writing = request.method === 'POST';
  if (writing && (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash)))) {
    return errorResponse(403, 'Refresh before saving.', 'CSRF_INVALID');
  }
  let change: NetworkLogChange | null = null;
  if (writing) {
    let raw: unknown;
    try { raw = await readRoleOperationJson(request, 1024); }
    catch (error) { return errorResponse(error instanceof RangeError ? 413 : 400, 'Invalid logging settings.', 'INVALID_LOG_SETTINGS'); }
    change = parseNetworkLogChange(raw);
    if (!change) return errorResponse(400, 'Choose an event and a verified log destination.', 'INVALID_LOG_SETTINGS');
  }
  const target = writing ? change?.destination?.guildId : new URL(request.url).searchParams.get('destination');
  if (target != null && !isValidSnowflake(target)) return errorResponse(400, 'Invalid destination server.', 'INVALID_DESTINATION');
  const cross = target != null && target !== guildId;
  const safeFetch: FetchLike = (url, init) => fetcher(url, { ...init, redirect: 'manual' });
  const authority = await authorizeGuildLive(auth, env, guildId, safeFetch, { includeLiveGuilds: true });
  if (!authority.ok) return authority.response;
  if (authority.reason !== 'owner' && authority.reason !== 'administrator') {
    return errorResponse(403, 'You need Discord Administrator to manage event logging.', 'LOG_ADMIN_REQUIRED');
  }

  let link: Link | null = null;
  let selectedChannelId: string | null = null;
  if (target) {
    const targetGuild = cross ? authority.liveGuilds?.find(guild => guild.id === target) : authority.guild;
    const reason = targetGuild && evaluateUserGuildAuthority(targetGuild).reason;
    if (!targetGuild || (reason !== 'owner' && reason !== 'administrator')) {
      return errorResponse(403, 'You need Discord Administrator in the destination server too.', 'LOG_DESTINATION_ADMIN_REQUIRED');
    }
    if (cross) {
      link = await env.DB.prepare(`SELECT owner_guild_id, peer_guild_id FROM server_network_peers
        WHERE state = 'active' AND ((owner_guild_id = ? AND peer_guild_id = ?) OR (owner_guild_id = ? AND peer_guild_id = ?))
        ORDER BY owner_guild_id LIMIT 1`).bind(guildId, target, target, guildId).first<Link>();
      if (!link) return errorResponse(409, 'Connect this server first or select This server.', 'LOG_DESTINATION_NOT_LINKED');
    }
    const blocked = serverPermissionResponse(await createServerPermissionCheck(env, safeFetch, 1800, true)(target));
    if (blocked) return blocked;
    const context = await fetchDiscordGuildLiveContext(env, target, auth.session.user_id, targetGuild, safeFetch);
    if (context.status !== 'ok' || context.guild?.id !== target || !context.channels) {
      return errorResponse(503, 'Could not verify Discord channels. Try again.', 'LOG_CHANNELS_UNVERIFIED');
    }
    const options = context.channels
      .filter(channel => isPrivateNetworkLogChannel(channel, target, context.guild?.roles ?? []))
      .map(channel => ({ id: channel.id, name: channel.name || channel.id }));
    if (!writing) return jsonResponse({ channels: options });
    selectedChannelId = options.find(channel => channel.id === change?.destination?.channelId)?.id ?? null;
    if (!selectedChannelId) return errorResponse(409, 'Choose a staff-only text channel that denies View Channel to @everyone and grants it only to staff roles.', 'PRIVATE_LOG_CHANNEL_REQUIRED');
  }

  if (change) {
    const now = Date.now();
    const audit = env.DB.prepare(`INSERT INTO guild_audit_events
      (id, guild_id, source, action, actor_user_id, actor_label, outcome, summary, created_at)
      SELECT ?, ?, 'dashboard', ?, ?, ?, 'ok', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), guildId, 'network.logging.' + (change.destination ? 'save' : 'disable'),
        auth.session.user_id, auth.session.user_id,
        (change.destination ? 'Saved logging: ' : 'Disabled logging: ') + networkLogLabels[change.kind], new Date(now).toISOString());
    if (!change.destination) {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM network_event_log_settings WHERE source_guild_id = ? AND kind = ?').bind(guildId, change.kind),
        audit,
      ]);
    } else {
      const operations = [
        env.DB.prepare(`INSERT INTO network_event_log_settings
          (source_guild_id, kind, target_guild_id, channel_id, link_owner_id, link_peer_id, revision, updated_by, updated_at)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE (? = ? OR EXISTS (SELECT 1 FROM server_network_peers WHERE owner_guild_id = ? AND peer_guild_id = ? AND state = 'active'))
          ON CONFLICT(source_guild_id, kind) DO UPDATE SET
            target_guild_id = excluded.target_guild_id, channel_id = excluded.channel_id, link_owner_id = excluded.link_owner_id,
            link_peer_id = excluded.link_peer_id, revision = excluded.revision, updated_by = excluded.updated_by, updated_at = excluded.updated_at,
            next_attempt_at = CASE WHEN link_suspended = 1 THEN 0 ELSE next_attempt_at END, link_suspended = 0,
            last_attempt_at = NULL, last_outcome = NULL, coalesced_count = 0`)
          .bind(guildId, change.kind, target, selectedChannelId, link?.owner_guild_id ?? null, link?.peer_guild_id ?? null,
            crypto.randomUUID(), auth.session.user_id, now, guildId, target, link?.owner_guild_id ?? null, link?.peer_guild_id ?? null),
        audit,
        env.DB.prepare(`INSERT INTO community_event_intake(guild_id, enabled)
          SELECT ?, 1 WHERE EXISTS (SELECT 1 FROM network_event_log_settings WHERE source_guild_id = ? AND kind = ?)
          ON CONFLICT(guild_id) DO UPDATE SET enabled = 1 WHERE enabled = 0`).bind(guildId, guildId, change.kind),
      ];
      const [edited] = await env.DB.batch(operations);
      if (!edited.meta.changes) return errorResponse(409, 'The connection changed. Refresh before saving.', 'LOG_DESTINATION_NOT_LINKED');
    }
  }
  const logs = await env.DB.prepare(`SELECT kind, target_guild_id AS targetGuildId, channel_id AS channelId,
    last_attempt_at AS lastAttemptAt, last_outcome AS lastOutcome, coalesced_count AS coalescedCount, link_suspended AS linkSuspended,
    (link_suspended = 0 AND (source_guild_id = target_guild_id OR EXISTS (SELECT 1 FROM server_network_peers p
      WHERE p.owner_guild_id = link_owner_id AND p.peer_guild_id = link_peer_id AND p.state = 'active'))) AS active
    FROM network_event_log_settings WHERE source_guild_id = ? ORDER BY kind`)
    .bind(guildId).all<NetworkLogSetting>();
  const accessible = new Set([guildId]);
  for (const guild of authority.liveGuilds ?? []) {
    const reason = evaluateUserGuildAuthority(guild).reason;
    if (reason === 'owner' || reason === 'administrator') accessible.add(guild.id);
  }
  return jsonResponse({ settings: logs.results.map(setting => setting.targetGuildId && accessible.has(setting.targetGuildId)
    ? setting : { ...setting, targetGuildId: null, channelId: null }) });
}
