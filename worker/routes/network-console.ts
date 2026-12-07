import type { NetworkChange } from '../../shared/network-console';
import { evaluateUserGuildAuthority, fetchDiscordReadWithRetry, type FetchLike } from '../lib/discord-api';
import { errorResponse, isConfiguredValue, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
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
  if (body.action === 'invite' || body.action === 'connect') {
    const peer = body.peerGuildId;
    return typeof peer === 'string' && peer !== guildId && isValidSnowflake(peer)
      ? { action: body.action, peerGuildId: peer } : null;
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

type InstallationProof =
  | { kind: 'installed'; ownerId?: string }
  | { kind: 'missing' | 'unavailable' | 'throttled' };

async function checkNetworkInstallation(env: Env, guildId: string, fetcher: FetchLike): Promise<InstallationProof> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return { kind: 'unavailable' };
  const headers = { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN };
  // Older Workers compatibility dates reject the error mode before sending.
  // Manual never follows a redirect; the non-OK response fails verification below.
  const noRedirect: FetchLike = (url, options) => fetcher(url, { ...options, redirect: 'manual' });
  try {
    const response = await fetchDiscordReadWithRetry('https://discord.com/api/v10/guilds/' + guildId, headers, noRedirect, 3500);
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      return { kind: response.status === 403 || response.status === 404 ? 'missing'
        : response.status === 429 ? 'throttled' : 'unavailable' };
    }
    const value = await response.json() as { id?: unknown; owner_id?: unknown } | null;
    if (value?.id !== guildId) return { kind: 'unavailable' };
    if (value.owner_id === undefined) return { kind: 'installed' };
    return typeof value.owner_id === 'string' && isValidSnowflake(value.owner_id)
      ? { kind: 'installed', ownerId: value.owner_id } : { kind: 'unavailable' };
  } catch {
    return { kind: 'unavailable' };
  }
}

function networkInstallationError(proof: Exclude<InstallationProof, {kind:'installed'}>, server: string) {
  if (proof.kind === 'missing') {
    return errorResponse(409, 'Intendant could not access ' + server + '. Check its installation in Setup.', 'NETWORK_INSTALLATION_MISSING');
  }
  if (proof.kind === 'throttled') {
    return errorResponse(429, 'Discord is rate-limiting the check for ' + server + '. Wait a moment and try again.', 'NETWORK_INSTALLATION_THROTTLED');
  }
  return errorResponse(503, 'Discord could not verify installation in ' + server + ' right now. Try the check again.', 'NETWORK_INSTALLATION_UNAVAILABLE');
}

export async function handleNetworkConsole(request: Request, env: Env, guildId: string, fetcher: FetchLike = fetch): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (request.method === 'POST' && (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash)))) {
    return errorResponse(403, 'Refresh the dashboard and try again.', 'CSRF_INVALID');
  }
  const input = request.method === 'POST' ? await readNetworkChange(request, guildId) : null;
  if (input instanceof Response) return input;
  const verifyPeer = request.method === 'GET' ? new URL(request.url).searchParams.get('verifyPeer') : null;
  if (verifyPeer !== null && (!isValidSnowflake(verifyPeer) || verifyPeer === guildId)) {
    return errorResponse(400, 'Choose another server to check.', 'INVALID_NETWORK_PEER');
  }
  const pair = input?.action === 'connect' || input?.action === 'invite' ? input : null;
  const peerId = pair?.peerGuildId ?? verifyPeer;
  const authority = await authorizeGuildLive(auth, env, guildId, fetcher, peerId ? { includeLiveGuilds: true } : undefined);
  if (!authority.ok) return authority.response;
  if (authority.reason !== 'owner') return errorResponse(403, 'Only the server owner can manage its network.', 'OWNER_REQUIRED');

  let verifiedCommonOwner = false;
  if (peerId) {
    const target = authority.liveGuilds?.find(guild => guild.id === peerId);
    if (!target || !evaluateUserGuildAuthority(target).authorized) {
      return errorResponse(403, 'Choose a server you currently manage in Discord.', 'NETWORK_PEER_ACCESS_REQUIRED');
    }
    if (pair?.action === 'connect' && !target.owner) {
      return errorResponse(403, 'The other server owner must approve a connection request.', 'NETWORK_PEER_OWNER_REQUIRED');
    }
    const [sourceProof, targetProof] = await Promise.all([
      checkNetworkInstallation(env, guildId, fetcher), checkNetworkInstallation(env, peerId, fetcher),
    ]);
    if (sourceProof.kind !== 'installed') return networkInstallationError(sourceProof, authority.guild.name);
    if (targetProof.kind !== 'installed') return networkInstallationError(targetProof, target.name);

    // Each GET proves the bot can access the exact guild. The fresh OAuth list
    // separately establishes ownership; any conflicting Bot API owner blocks the direct action.
    if (sourceProof.ownerId !== undefined && sourceProof.ownerId !== auth.session.user_id) {
      return errorResponse(403, 'Only the current server owner can manage its network.', 'OWNER_REQUIRED');
    }
    verifiedCommonOwner = target.owner && (targetProof.ownerId === undefined || targetProof.ownerId === auth.session.user_id);
    if (pair?.action === 'connect' && !verifiedCommonOwner) {
      return errorResponse(403, 'The other server owner must approve a connection request.', 'NETWORK_PEER_OWNER_REQUIRED');
    }
    if (verifyPeer) return jsonResponse({ ready: true, mode: verifiedCommonOwner ? 'connect' : 'invite' });
  }
  if (input) {
    const changed = await applyNetworkChange(env.DB, guildId, authority.guild.name, input, { verifiedCommonOwner });
    if (!changed) return errorResponse(409, 'That action is unavailable. Refresh to check the current connection or server limit.', 'NETWORK_ACTION_UNAVAILABLE');
  }
  return jsonResponse(await loadNetworkWorkspace(env.DB, guildId));
}
