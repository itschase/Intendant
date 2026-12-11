import { parseNetworkProfileChange, type NetworkProfiles, type NetworkProfileChange } from '../../shared/network-profiles';
import type { FetchLike } from '../lib/discord-api';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const invalid = () => errorResponse(400, 'Check the profile fields and try again.', 'INVALID_NETWORK_PROFILE');
const maxBodyBytes = 4096;

async function readChange(request: Request): Promise<NetworkProfileChange | Response> {
  const reader = request.body?.getReader();
  if (!reader) return invalid();
  const bytes = new Uint8Array(maxBodyBytes);
  let length = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      if (length + next.value.length > bytes.length) {
        await reader.cancel();
        return errorResponse(413, 'Profile request is too large.', 'NETWORK_PROFILE_TOO_LARGE');
      }
      bytes.set(next.value, length);
      length += next.value.length;
    }
    return parseNetworkProfileChange(JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes.subarray(0, length)))) ?? invalid();
  } catch {
    return invalid();
  } finally {
    reader.releaseLock();
  }
}

export async function loadNetworkProfiles(db: D1Database, guildId: string, serverName: string): Promise<NetworkProfiles> {
  const [network, server] = await Promise.all([
    db.prepare(`SELECT n.name, p.display_name, p.description, p.accent_hex, p.version
      FROM server_networks n LEFT JOIN network_workspace_profiles p ON p.owner_guild_id = n.owner_guild_id
      WHERE n.owner_guild_id = ?`).bind(guildId).first<{ name: string; display_name: string | null; description: string | null; accent_hex: string | null; version: number | null }>(),
    db.prepare('SELECT label, description, version FROM network_local_server_profiles WHERE guild_id = ?').bind(guildId)
      .first<{ label: string | null; description: string; version: number }>(),
  ]);
  return {
    networkName: network?.name ?? null,
    serverName,
    network: network ? { displayName: network.display_name ?? '', description: network.description ?? '', accentHex: network.accent_hex ?? '', version: network.version ?? 0 } : null,
    server: { label: server?.label ?? '', description: server?.description ?? '', version: server?.version ?? 0 },
  };
}

export async function saveNetworkProfileChange(db: D1Database, guildId: string, change: NetworkProfileChange): Promise<boolean> {
  // Compare-and-set on the first save as well as edits; existing topology and
  // connection-visible names aren't mutated by a private profile update.
  if (change.scope === 'network') {
    const values = [change.displayName || null, change.description, change.accentHex || null] as const;
    const stmt = change.version === 0
      ? db.prepare(`INSERT OR IGNORE INTO network_workspace_profiles (owner_guild_id, display_name, description, accent_hex, version)
          SELECT owner_guild_id, ?, ?, ?, 1 FROM server_networks WHERE owner_guild_id = ?`).bind(...values, guildId)
      : db.prepare(`UPDATE network_workspace_profiles SET display_name = ?, description = ?, accent_hex = ?, version = version + 1
          WHERE owner_guild_id = ? AND version = ?`).bind(...values, guildId, change.version);
    return (await stmt.run()).meta.changes === 1;
  }
  const values = [change.label || null, change.description] as const;
  const stmt = change.version === 0
    ? db.prepare('INSERT OR IGNORE INTO network_local_server_profiles (label, description, guild_id, version) VALUES (?, ?, ?, 1)').bind(...values, guildId)
    : db.prepare(`UPDATE network_local_server_profiles SET label = ?, description = ?, version = version + 1
        WHERE guild_id = ? AND version = ?`).bind(...values, guildId, change.version);
  return (await stmt.run()).meta.changes === 1;
}

export async function handleNetworkProfiles(request: Request, env: Env, guildId: string, fetcher: FetchLike = fetch): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (request.method === 'POST' && (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash)))) {
    return errorResponse(403, 'Refresh the dashboard and try again.', 'CSRF_INVALID');
  }
  const change = request.method === 'POST' ? await readChange(request) : null;
  if (change instanceof Response) return change;
  const authority = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authority.ok) return authority.response;
  if (authority.reason !== 'owner' && authority.reason !== 'administrator') {
    return errorResponse(403, 'Administrator is required to manage these profiles.', 'ADMINISTRATOR_REQUIRED');
  }
  if (change && !(await saveNetworkProfileChange(env.DB, guildId, change))) {
    return errorResponse(409, 'This profile changed or is no longer available. Reload to review it before saving.', 'NETWORK_PROFILE_CONFLICT');
  }
  return jsonResponse(await loadNetworkProfiles(env.DB, guildId, authority.guild.name));
}
