import { readSocialAlertMessage } from '../../shared/social-alert-message';
import type {
  NetworkSocialDestination, NetworkSocialOptions, NetworkSocialServer, NetworkSocialWorkspace,
} from '../../shared/network-social-alerts';
import { readRoleOperationJson } from '../lib/discord-role-operation';
import { fetchDiscordGuildLiveContext, type FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { NETWORK_SOCIAL_DESTINATION_LIMIT, networkSocialMembership, networkSocialRoleIds } from '../lib/network-social-alerts';
import { buildDestinationChannelsForViewer } from '../lib/publisher';
import { parseRawBits } from '../lib/roles';
import { createServerPermissionCheck, serverPermissionResponse } from '../lib/server-permission-lock';
import { prepareSocialAlertMessage, saveSocialMessageSnapshot } from '../lib/social-message-store';
import type { DiscordPartialGuild, Env } from '../types';
import type { SocialAlertDeliveryRecord, SocialProviderId } from '../../shared/types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

interface TargetRow {
  id: string;
  guild_id: string;
  channel_id: string;
  channel_name: string;
  allow_role_mentions_json: string;
  enabled: number;
  latest_status: SocialAlertDeliveryRecord['status'] | null;
  latest_at: string | null;
}

interface CandidateRow { guild_id: string; owner_guild_id: string }

function isGuildAdmin(guild: DiscordPartialGuild) {
  return guild.owner || (parseRawBits(guild.permissions) & 8n) === 8n;
}

function mapDestination(row: TargetRow): NetworkSocialDestination {
  return {
    ruleId: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    channelName: row.channel_name,
    roleIds: networkSocialRoleIds(JSON.parse(row.allow_role_mentions_json), row.guild_id) ?? [],
    enabled: row.enabled === 1,
    ...(row.latest_status && row.latest_at ? { latest: { status: row.latest_status, at: row.latest_at } } : {}),
  };
}

export async function handleNetworkSocialDestinations(
  request: Request, env: Env, guildId: string, ruleId: string, fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId) || !/^srule_[0-9a-f-]{36}$/i.test(ruleId)) {
    return errorResponse(400, 'Invalid alert or server.', 'INVALID_RULE_CONFIG');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (request.method !== 'GET') {
    if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
    if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
      return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
    }
  }
  const authority = await authorizeGuildLive(auth, env, guildId, fetcher, { includeLiveGuilds: true });
  if (!authority.ok) return authority.response;
  if (!isGuildAdmin(authority.guild)) {
    return errorResponse(403, 'Administrator is required on the source server.', 'NETWORK_SOCIAL_ADMIN_REQUIRED');
  }

  // Only the native alert composer is portable: do not copy webhook credentials,
  // custom legacy templates, attachment IDs, previous deliveries, or history.
  const parent = await env.DB.prepare(`SELECT r.provider, r.source_id, r.revision_id AS revision_id,
    json_extract(rev.payload_json,'$.socialMessage') AS message_json
    FROM social_alert_rules r JOIN embed_template_revisions rev
    ON rev.id = r.revision_id AND rev.guild_id = r.guild_id AND rev.template_id = r.template_id
    WHERE r.guild_id = ? AND r.id = ? AND r.network_source_rule_id IS NULL`)
    .bind(guildId, ruleId).first<{ provider: SocialProviderId; source_id: string; revision_id: string; message_json: string | null }>();
  if (!parent) return errorResponse(404, 'Source alert not found.', 'NOT_FOUND');
  const message = parent.message_json ? readSocialAlertMessage(JSON.parse(parent.message_json)) : null;
  if (!message) return errorResponse(400, 'Save this alert with the Social Alerts composer before adding network destinations.', 'NONPORTABLE_ALERT');

  const adminGuilds = new Map((authority.liveGuilds ?? []).filter(isGuildAdmin).map(g => [g.id, g]));
  const url = new URL(request.url);
  let body: Record<string, unknown> | undefined;
  if (request.method !== 'GET') {
    try {
      const parsed = await readRoleOperationJson(request, 2048);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid body');
      body = parsed as Record<string, unknown>;
    } catch (error) {
      if (error instanceof RangeError) return errorResponse(413, 'Destination settings are too large.', 'BODY_TOO_LARGE');
      return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
    }
  }
  const target = body?.guildId ?? url.searchParams.get('guildId');

  // No usable metadata is exposed for servers the viewer cannot administer.
  if (!target && request.method === 'GET') {
    const candidates = await env.DB.prepare(`WITH same_network(owner_guild_id) AS (
      SELECT owner_guild_id FROM server_networks WHERE owner_guild_id = ?1
      UNION SELECT owner_guild_id FROM server_network_peers WHERE peer_guild_id = ?1 AND state = 'active'
    )
    SELECT owner_guild_id AS guild_id, owner_guild_id FROM same_network WHERE owner_guild_id <> ?1
    UNION SELECT p.peer_guild_id AS guild_id, p.owner_guild_id FROM same_network s JOIN server_network_peers p
      ON p.owner_guild_id = s.owner_guild_id WHERE p.state = 'active' AND p.peer_guild_id <> ?1
    ORDER BY owner_guild_id, guild_id`).bind(guildId).all<CandidateRow>();
    const servers = new Map<string, NetworkSocialServer>();
    for (const row of candidates.results) {
      const entry = adminGuilds.get(row.guild_id);
      if (entry && !servers.has(row.guild_id)) {
        servers.set(row.guild_id, { id: entry.id, name: entry.name, networkOwnerGuildId: row.owner_guild_id });
      }
    }
    const rows = await env.DB.prepare(`SELECT r.id, r.guild_id, r.channel_id, r.channel_name, r.allow_role_mentions_json,
      r.network_enabled AS enabled, d.status AS latest_status, d.updated_at AS latest_at
      FROM social_alert_rules r LEFT JOIN social_alert_deliveries d ON d.id = (
        SELECT item.id FROM social_alert_deliveries item
        WHERE item.rule_id = r.id AND item.guild_id = r.guild_id AND item.dedupe_key NOT LIKE 'test:%'
          AND item.created_at >= COALESCE(r.network_configured_at, r.created_at)
        ORDER BY item.created_at DESC LIMIT 1
      ) WHERE r.network_source_rule_id = ? ORDER BY r.channel_name LIMIT ?`)
      .bind(ruleId, NETWORK_SOCIAL_DESTINATION_LIMIT).all<TargetRow>();
    const payload: NetworkSocialWorkspace = {
      servers: [...servers.values()].sort((a, b) => a.name.localeCompare(b.name)),
      destinations: rows.results.filter(r => adminGuilds.has(r.guild_id)).map(mapDestination),
    };
    return jsonResponse(payload);
  }

  const destinationGuild = typeof target === 'string' && target !== guildId && isValidSnowflake(target)
    ? adminGuilds.get(target) : undefined;
  if (!destinationGuild) return errorResponse(403, 'Administrator is required on both servers.', 'NETWORK_SOCIAL_ADMIN_REQUIRED');
  const targetId = destinationGuild.id;
  const now = new Date().toISOString();

  // A destination can still be removed from service after a network disconnect.
  if (request.method === 'DELETE') {
    await env.DB.prepare(`UPDATE social_alert_rules SET network_enabled = 0, updated_by_user_id = ?, updated_at = ?
      WHERE network_source_rule_id = ? AND guild_id = ?`).bind(auth.session.user_id, now, ruleId, targetId).run();
    return jsonResponse({ ok: true });
  }

  const membership = await env.DB.prepare(`SELECT owner_guild_id FROM server_networks n
    WHERE ${networkSocialMembership('n.owner_guild_id', '?1')} AND ${networkSocialMembership('n.owner_guild_id', '?2')}
    ORDER BY owner_guild_id LIMIT 1`).bind(guildId, targetId).first<{ owner_guild_id: string }>();
  if (!membership) return errorResponse(409, 'Connect these servers in an active network first.', 'NETWORK_DISCONNECTED');

  const gate = serverPermissionResponse(await createServerPermissionCheck(env, fetcher, 2000, true)(targetId));
  if (gate) return gate;
  const context = await fetchDiscordGuildLiveContext(env, targetId, auth.session.user_id, destinationGuild, fetcher);
  if (!context.guild || !context.channels || !context.botMember) {
    return errorResponse(503, 'Could not verify destination channels with Discord.', 'DISCORD_API_UNAVAILABLE');
  }
  const options: NetworkSocialOptions = {
    channels: buildDestinationChannelsForViewer({
      guild: context.guild, botMember: context.botMember, channels: context.channels,
      threads: [], viewerGuild: destinationGuild, viewerUserId: auth.session.user_id, viewerMember: context.viewerMember,
    }).filter(c => c.botCanSend && c.botCanEmbed).map(c => ({ id: c.id, name: c.name })),
    roles: context.guild.roles.filter(r => r.id !== targetId).map(r => ({
      id: r.id, name: r.name, colorHex: r.color ? '#' + r.color.toString(16).padStart(6, '0') : null, position: r.position,
    })).sort((a, b) => b.position - a.position),
  };
  if (request.method === 'GET') return jsonResponse(options);

  if (typeof body?.enabled !== 'boolean') return errorResponse(400, 'Choose whether to enable this destination.', 'INVALID_RULE_CONFIG');
  const nextEnabled = Number(body.enabled);
  const destChannel = options.channels.find(c => c.id === body?.channelId);
  if (!destChannel) return errorResponse(403, 'Choose a channel Intendant can publish to on the destination server.', 'CHANNEL_ACCESS_DENIED');
  const roleIds = networkSocialRoleIds(body?.roleIds, targetId);
  if (!roleIds || roleIds.some(id => !options.roles.some(r => r.id === id))) {
    return errorResponse(400, 'Choose up to 10 roles from the destination server. Everyone is not allowed.', 'INVALID_DESTINATION_ROLES');
  }

  const child = await env.DB.prepare('SELECT id FROM social_alert_rules WHERE network_source_rule_id = ? AND guild_id = ?')
    .bind(ruleId, targetId).first<{ id: string }>();
  if (!child) {
    const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM social_alert_rules WHERE network_source_rule_id = ?')
      .bind(ruleId).first<{ count: number }>();
    if ((count?.count ?? 0) >= NETWORK_SOCIAL_DESTINATION_LIMIT) {
      return errorResponse(409, 'This alert has five network destinations.', 'NETWORK_DESTINATION_LIMIT');
    }
  }
  const duplicate = await env.DB.prepare(`SELECT 1 FROM social_alert_rules WHERE guild_id = ? AND channel_id = ?
    AND source_id = ? AND thread_id IS NULL AND id <> ?`).bind(targetId, destChannel.id, parent.source_id, child?.id ?? '').first();
  if (duplicate) return errorResponse(409, 'This source already has an alert in that destination channel.', 'NETWORK_DESTINATION_CONFLICT');
  await ensureGuildParentRow(env.DB, targetId, destinationGuild.name, destinationGuild.icon, now);
  const childId = child?.id ?? 'srule_' + crypto.randomUUID();
  const prepared = prepareSocialAlertMessage(message, parent.provider);
  if (prepared.error) return errorResponse(400, prepared.error, 'INVALID_ALERT_MESSAGE');
  const snapshot = await saveSocialMessageSnapshot(env.DB, {
    guildId: targetId, ruleId: childId, draft: prepared.draft, vars: prepared.vars, mode: 'components_v2',
    actorId: auth.session.user_id, now,
  });
  // Re-read the exact parent revision, network membership and capacity at the write.
  // A second concurrent creation cannot insert the same server or consume a sixth slot.
  const persisted = await env.DB.prepare(`INSERT INTO social_alert_rules (
    id, guild_id, source_id, provider, name, enabled, event_types_json, channel_id, channel_name,
    template_id, revision_id, sender_mode, allow_role_mentions_json, author_filter, keyword_filters_json,
    cooldown_seconds, offline_edit_enabled, created_by_user_id, updated_by_user_id, created_at, updated_at,
    network_source_rule_id, network_owner_guild_id, network_enabled, network_configured_at
  ) SELECT ?1, ?2, p.source_id, p.provider, p.name, 0, p.event_types_json, ?3, ?4,
    ?5, ?6, 'bot', ?7, p.author_filter, p.keyword_filters_json, p.cooldown_seconds, p.offline_edit_enabled,
    ?8, ?8, ?9, ?9, p.id, ?10, ?15, ?9 FROM social_alert_rules p
  WHERE p.guild_id = ?11 AND p.id = ?12 AND p.revision_id = ?13 AND p.source_id = ?16 AND p.network_source_rule_id IS NULL
    AND ${networkSocialMembership('?10', '?11')} AND ${networkSocialMembership('?10', '?2')}
    AND EXISTS (SELECT 1 FROM server_networks WHERE owner_guild_id = ?10)
    AND NOT EXISTS (SELECT 1 FROM social_alert_rules r
      WHERE r.guild_id = ?2 AND r.channel_id = ?3 AND r.source_id = p.source_id AND r.thread_id IS NULL AND r.id <> ?1)
    AND (EXISTS (SELECT 1 FROM social_alert_rules r WHERE r.id = ?1 AND r.network_source_rule_id = ?12 AND r.guild_id = ?2)
      OR (SELECT COUNT(*) FROM social_alert_rules WHERE network_source_rule_id = ?12) < ?14)
  ON CONFLICT(id) DO UPDATE SET network_enabled = excluded.network_enabled, enabled = 0, channel_id = excluded.channel_id, channel_name = excluded.channel_name,
    template_id = excluded.template_id, revision_id = excluded.revision_id, name = excluded.name,
    event_types_json = excluded.event_types_json, author_filter = excluded.author_filter,
    keyword_filters_json = excluded.keyword_filters_json, cooldown_seconds = excluded.cooldown_seconds,
    offline_edit_enabled = excluded.offline_edit_enabled, allow_role_mentions_json = excluded.allow_role_mentions_json,
    network_owner_guild_id = excluded.network_owner_guild_id, network_configured_at = excluded.network_configured_at, updated_at = excluded.updated_at,
    updated_by_user_id = excluded.updated_by_user_id, sender_mode = 'bot', thread_id = NULL, webhook_id = NULL,
    sender_profile_id = NULL, sender_name_override = NULL, sender_avatar_override = NULL,
    last_live_publication_id = CASE WHEN social_alert_rules.channel_id <> excluded.channel_id THEN NULL
      ELSE social_alert_rules.last_live_publication_id END
  WHERE social_alert_rules.guild_id = excluded.guild_id
    AND social_alert_rules.network_source_rule_id = excluded.network_source_rule_id`)
    .bind(childId, targetId, destChannel.id, destChannel.name, snapshot.templateId, snapshot.revisionId, JSON.stringify(roleIds),
      auth.session.user_id, now, membership.owner_guild_id, guildId, ruleId, parent.revision_id, NETWORK_SOCIAL_DESTINATION_LIMIT, nextEnabled, parent.source_id)
    .run().catch((error: unknown) => {
      if (error instanceof Error && error.message.includes('UNIQUE constraint failed: social_alert_rules.network_source_rule_id')) return null;
      throw error;
    });
  if (!persisted?.meta.changes) {
    return errorResponse(409, 'A matching alert already exists or the source/network changed. Refresh before trying again.', 'NETWORK_DESTINATION_CONFLICT');
  }
  const result: NetworkSocialDestination = { guildId: targetId, ruleId: childId, channelId: destChannel.id,
    channelName: destChannel.name, roleIds, enabled: body.enabled };
  return jsonResponse(result);
}
