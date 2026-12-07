import { emptyCreatorHub, validateCreatorHub } from '../../shared/creator-hub';
import type { FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

async function boundedJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Invalid JSON.');
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let count = 0;
  let input = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(input + decoder.decode());
      count += value.length;
      if (count > 32 * 1024) throw new Error('Body exceeds limit.');
      input += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function handleCreatorHub(request: Request, env: Env, guildId: string, fetcher: FetchLike = fetch): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  if (request.method !== 'GET' && request.method !== 'PUT') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (request.method === 'PUT') {
    if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
    if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
      return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
    }
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  if (request.method === 'GET') {
    const row = await env.DB.prepare('SELECT version, hub_json FROM creator_hubs WHERE guild_id = ?')
      .bind(guildId).first<{ version: number; hub_json: string }>();
    return jsonResponse(row ? { hub: validateCreatorHub(JSON.parse(row.hub_json)), version: row.version }
      : { hub: emptyCreatorHub, version: 0 });
  }

  let hub;
  let version;
  try {
    const input = await boundedJson(request) as { hub: unknown; version: number } | null;
    if (!input || !Number.isSafeInteger(input.version) || input.version < 0 || input.version >= Number.MAX_SAFE_INTEGER) {
      throw new Error('Invalid revision.');
    }
    version = input.version;
    hub = validateCreatorHub(input.hub);
  } catch (error) {
    return errorResponse(400, error instanceof SyntaxError ? 'Invalid JSON.' :
      error instanceof Error ? error.message : 'Invalid creator hub.', 'INVALID_CREATOR_HUB');
  }

  const now = new Date().toISOString();
  const actor = auth.session.user_id;
  const serialized = JSON.stringify(hub);
  // Initial insert is separately guarded; a stale write can never replace an existing hub.
  if (version === 0) {
    await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, now);
  }
  const result = version === 0
    ? await env.DB.prepare('INSERT INTO creator_hubs (guild_id, version, hub_json, updated_by_user_id, updated_at) VALUES (?, 1, ?, ?, ?) ON CONFLICT(guild_id) DO NOTHING')
        .bind(guildId, serialized, actor, now).run()
    : await env.DB.prepare('UPDATE creator_hubs SET hub_json = ?, version = version + 1, updated_by_user_id = ?, updated_at = ? WHERE guild_id = ? AND version = ?')
        .bind(serialized, actor, now, guildId, version).run();
  if (result.meta.changes !== 1) return errorResponse(409, 'This hub changed in another tab. Reload before saving.', 'CREATOR_HUB_CONFLICT');
  return jsonResponse({ hub, version: version + 1 });
}
