import type { NetworkChange } from '../../shared/network-console';
import { evaluateUserGuildAuthority, fetchDiscordReadWithRetry, type FetchLike } from '../lib/discord-api';
import { errorResponse, isConfiguredValue, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { applyNetworkChange, loadNetworkWorkspace } from '../lib/network-console';
import { createServerPermissionCheck, serverPermissionMessage, serverPermissionResponse, type ServerPermissionState } from '../lib/server-permission-lock';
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

function networkPermissionError(state: Exclude<ServerPermissionState, 'ready'>, server: string) {
  return errorResponse(state === 'unverified' ? 503 : 403, server + ' — ' + serverPermissionMessage(state),
    state === 'unverified' ? 'BOT_PERMISSIONS_UNVERIFIED' : 'BOT_ADMINISTRATOR_REQUIRED');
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
  const sourceOwner = authority.reason === 'owner';
  if (!sourceOwner && authority.reason !== 'administrator') {
    return errorResponse(403, 'Discord Administrator is required to manage this server’s network.', 'NETWORK_ADMIN_REQUIRED');
  }
  // Only a verified, two-sided connection can bypass the owner approval workflow.
  if (input && !sourceOwner && input.action !== 'save' && input.action !== 'connect') {
    return errorResponse(403, 'Only the server owner can perform this network action.', 'OWNER_REQUIRED');
  }

  let verifiedPairAdministrator = false;
  if (peerId) {
    const target = authority.liveGuilds?.find(guild => guild.id === peerId);
    const targetAuthority = target && evaluateUserGuildAuthority(target);
    if (!target || !targetAuthority?.authorized) {
      return errorResponse(403, 'Choose a server you currently manage in Discord.', 'NETWORK_PEER_ACCESS_REQUIRED');
    }
    const peerCanConnect = targetAuthority.reason === 'owner' || targetAuthority.reason === 'administrator';
    if (!peerCanConnect && (pair?.action === 'connect' || !sourceOwner)) {
      return errorResponse(403, 'Connecting directly requires Discord Administrator on both servers.', 'NETWORK_PEER_ADMIN_REQUIRED');
    }
    const [sourceProof, targetProof] = await Promise.all([
      checkNetworkInstallation(env, guildId, fetcher), checkNetworkInstallation(env, peerId, fetcher),
    ]);
    if (sourceProof.kind !== 'installed') return networkInstallationError(sourceProof, authority.guild.name);
    if (targetProof.kind !== 'installed') return networkInstallationError(targetProof, target.name);
    // Each GET proves the bot can access the exact guild. The fresh OAuth list
    // establishes authority; disagreeing ownership evidence fails closed.
    if (sourceOwner && sourceProof.ownerId !== undefined && sourceProof.ownerId !== auth.session.user_id) {
      return errorResponse(403, 'Only the current server owner can manage its network.', 'OWNER_REQUIRED');
    }
    verifiedPairAdministrator = peerCanConnect && (targetAuthority.reason !== 'owner'
      || targetProof.ownerId === undefined || targetProof.ownerId === auth.session.user_id);
    if (!verifiedPairAdministrator && (pair?.action === 'connect' || !sourceOwner)) {
      return errorResponse(403, 'Discord could not verify Administrator authority on both servers.', 'NETWORK_PEER_ADMIN_REQUIRED');
    }
    const direct = pair?.action === 'connect' || (verifyPeer !== null && verifiedPairAdministrator);
    const noRedirect: FetchLike = (url, options) => fetcher(url, { ...options, redirect: 'manual' });
    const checkPermissions = createServerPermissionCheck(env, noRedirect, 1800, direct);
    if (direct) {
      const [sourcePermissions, targetPermissions] = await Promise.all([checkPermissions(guildId), checkPermissions(peerId)]);
      if (sourcePermissions !== 'ready') return networkPermissionError(sourcePermissions, authority.guild.name);
      if (targetPermissions !== 'ready') return networkPermissionError(targetPermissions, target.name);
      if (pair?.action === 'connect') {
        // The installation checks can take several seconds. Read the actor's
        // rights again at the write boundary and never fall back to an invitation.
        const current = await authorizeGuildLive(auth, env, guildId, noRedirect, { includeLiveGuilds: true });
        if (!current.ok) return current.response;
        const currentPeer = current.liveGuilds?.find(guild => guild.id === peerId);
        const currentPeerReason = currentPeer && evaluateUserGuildAuthority(currentPeer).reason;
        const stillAdmin = (reason: typeof current.reason | undefined, ownerId?: string) =>
          reason === 'administrator' || (reason === 'owner' && ownerId === auth.session.user_id);
        if (!stillAdmin(current.reason, sourceProof.ownerId) || !stillAdmin(currentPeerReason, targetProof.ownerId)) {
          return errorResponse(403, 'Administrator access changed. Refresh connections before trying again.', 'NETWORK_PEER_ADMIN_REQUIRED');
        }
      }
    } else {
      const peerPermissionBlock = serverPermissionResponse(await checkPermissions(peerId));
      if (peerPermissionBlock) return peerPermissionBlock;
    }
    if (verifyPeer) return jsonResponse({ ready: true, mode: verifiedPairAdministrator ? 'connect' : 'invite' });
  }
  if (input) {
    const changed = await applyNetworkChange(env.DB, guildId, authority.guild.name, input, { verifiedPairAdministrator });
    if (!changed) return errorResponse(409, 'That action is unavailable. Refresh to check the current connection or server limit.', 'NETWORK_ACTION_UNAVAILABLE');
  }
  return jsonResponse(await loadNetworkWorkspace(env.DB, guildId));
}
