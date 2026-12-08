import { verifyReceiverDiscovery } from '../../shared/community-ingest-auth';
import { parseManagedAnnouncementScope, readGatewayHostKey } from '../lib/announcement-scope';
import type { Env } from '../types';

const headers = { 'Cache-Control': 'no-store' };

/** An authenticated, read-only directory. The installation never supplies a guild ID. */
export async function handleReceiverPairing(request: Request, env: Env, now = Date.now()) {
  const key = readGatewayHostKey(env);
  if (!key) return new Response(null, { status: 404, headers });
  if (!await verifyReceiverDiscovery(key, request, now)) return new Response(null, { status: 401, headers });
  const scope = [...parseManagedAnnouncementScope(env).guildIds];
  if (!scope.length) return Response.json({ version: 1, guildIds: [] }, { headers });
  const markers = scope.map(() => '?').join(',');
  const guilds = await env.DB.prepare('SELECT guild_id FROM community_event_intake WHERE enabled = 1 AND guild_id IN (' +
    markers + ') ORDER BY guild_id').bind(...scope).all<{ guild_id: string }>();
  return Response.json({ version: 1, guildIds: guilds.results.map(row => row.guild_id) }, { headers });
}
