import type { NetworkChange } from '../../shared/network-console';
import type { FetchLike } from '../lib/discord-api';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { applyNetworkChange, loadNetworkWorkspace } from '../lib/network-console';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

export function parseNetworkChange(raw: unknown, guildId: string): NetworkChange | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  if (body.action === 'save') {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    return name && name.length <= 80 ? { action: 'save', name } : null;
  }
  if (body.action === 'invite') {
    const peer = body.peerGuildId;
    return typeof peer === 'string' && peer !== guildId && isValidSnowflake(peer)
      ? { action: 'invite', peerGuildId: peer } : null;
  }
  if (typeof body.otherGuildId !== 'string' || body.otherGuildId === guildId || !isValidSnowflake(body.otherGuildId)
    || (body.direction !== 'outbound' && body.direction !== 'inbound')) return null;
  const pair = { direction: body.direction, otherGuildId: body.otherGuildId } as const;
  switch (body.action) {
    case 'directory': return typeof body.enabled === 'boolean' ? { ...pair, action: body.action, enabled: body.enabled } : null;
    case 'accept':
    case 'resume':
    case 'pause':
    case 'disconnect': return { ...pair, action: body.action };
    default: return null;
  }
}

const maxBodyBytes = 2048;

async function readNetworkChange(request: Request, guildId: string): Promise<NetworkChange | Response> {
  const reader = request.body?.getReader();
  const invalid = () => errorResponse(400, 'Check the network settings and try again.', 'INVALID_NETWORK_CHANGE');
  if (!reader) return invalid();
  const bytes = new Uint8Array(maxBodyBytes);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > maxBodyBytes) {
        await reader.cancel();
        return errorResponse(413, 'Network settings request is too large.', 'NETWORK_REQUEST_TOO_LARGE');
      }
      bytes.set(value, length);
      length += value.length;
    }
    return parseNetworkChange(JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes.subarray(0, length))), guildId) ?? invalid();
  } catch {
    return invalid();
  } finally {
    reader.releaseLock();
  }
}

export async function handleNetworkConsole(request: Request, env: Env, guildId: string, fetcher: FetchLike = fetch): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (request.method === 'POST' && (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash)))) {
    return errorResponse(403, 'Refresh the dashboard and try again.', 'CSRF_INVALID');
  }
  const authority = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authority.ok) return authority.response;
  if (authority.reason !== 'owner') return errorResponse(403, 'Only the server owner can manage its network.', 'OWNER_REQUIRED');
  if (request.method === 'POST') {
    const input = await readNetworkChange(request, guildId);
    if (input instanceof Response) return input;
    const changed = await applyNetworkChange(env.DB, guildId, authority.guild.name, input);
    if (!changed) return errorResponse(409, 'That action is unavailable. Refresh to check the current connection or server limit.', 'NETWORK_ACTION_UNAVAILABLE');
  }
  return jsonResponse(await loadNetworkWorkspace(env.DB, guildId));
}
