import { verifyReceiverDiscovery } from '../../shared/community-ingest-auth';
import { parseManagedAnnouncementScope, readGatewayHostKey, usesInstalledAnnouncementGuilds } from '../lib/announcement-scope';
import type { Env } from '../types';

const headers = { 'Cache-Control': 'no-store' };

/** An authenticated, read-only directory. The installation never supplies a guild ID. */
export async function handleReceiverPairing(request: Request, env: Env, now = Date.now()) {
  const key = readGatewayHostKey(env);
  if (!key) return new Response(null, { status: 404, headers });
  if (!await verifyReceiverDiscovery(key, request, now)) return new Response(null, { status: 401, headers });
  if (usesInstalledAnnouncementGuilds(env)) {
    const guilds = await env.DB.prepare(`SELECT i.guild_id FROM community_event_intake i
      JOIN guilds g ON g.id = i.guild_id
      WHERE i.enabled = 1 AND g.installed_at IS NOT NULL AND g.last_diagnostic_status <> 'not_installed'
        AND (EXISTS (SELECT 1 FROM announcement_rules a
          WHERE a.guild_id = i.guild_id AND a.enabled = 1 AND a.id = 'announcement-' || a.kind)
          OR EXISTS (SELECT 1 FROM network_event_log_settings n WHERE n.source_guild_id = i.guild_id AND n.link_suspended = 0
            AND (n.source_guild_id = n.target_guild_id OR EXISTS (SELECT 1 FROM server_network_peers p
              WHERE p.owner_guild_id = n.link_owner_id AND p.peer_guild_id = n.link_peer_id AND p.state = 'active'))))
      ORDER BY i.guild_id`).all<{ guild_id: string }>();
    return Response.json({ version: 1, guildIds: guilds.results.map(row => row.guild_id) }, { headers });
  }
  const scope = [...parseManagedAnnouncementScope(env).guildIds];
  if (!scope.length) return Response.json({ version: 1, guildIds: [] }, { headers });
  const markers = scope.map(() => '?').join(',');
  const guilds = await env.DB.prepare('SELECT guild_id FROM community_event_intake WHERE enabled = 1 AND guild_id IN (' +
    markers + ') ORDER BY guild_id').bind(...scope).all<{ guild_id: string }>();
  return Response.json({ version: 1, guildIds: guilds.results.map(row => row.guild_id) }, { headers });
}
