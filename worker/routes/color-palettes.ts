import { parsePalette } from '../../shared/color-palettes';
import { createColorPalette, deleteColorPalette, listColorPalettes, updateColorPalette } from '../lib/color-palettes';
import type { FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const validId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
export async function handleColorPalettes(request: Request, env: Env, guildId: string, fetcher: FetchLike): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (request.method === 'GET') {
    const after = new URL(request.url).searchParams.get('after') ?? '';
    if (after && !validId(after)) return errorResponse(400, 'Invalid palette page.', 'INVALID_CURSOR');
    return jsonResponse(await listColorPalettes(env.DB, guildId, after));
  }
  if (!['POST', 'PATCH', 'DELETE'].includes(request.method)) return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!access.guild.owner) return errorResponse(403, 'Only the server owner can save or remove palettes.', 'OWNER_REQUIRED');
  if (!verifySameOrigin(request, env) || !await verifyCsrfHeader(request, auth.session.csrf_token_hash)) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const body: unknown = await request.json().catch(() => null);
  const fields = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const actor = auth.session.user_id;
  const draft = request.method === 'DELETE' ? null : parsePalette(body);
  if (request.method !== 'DELETE' && !draft) return errorResponse(400, 'Enter a name and valid hex colors.', 'INVALID_PALETTE');
  if (request.method === 'POST' && draft) {
    await ensureGuildParentRow(env.DB, guildId, access.guild.name, access.guild.icon ?? null, new Date().toISOString());
    return jsonResponse(await createColorPalette(env.DB, guildId, actor, draft));
  }
  const { id, version } = fields;
  if (!validId(id) || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
    return errorResponse(400, 'Invalid palette revision.', 'INVALID_PALETTE_REVISION');
  }
  const result = draft ? await updateColorPalette(env.DB, guildId, actor, id, version, draft)
    : await deleteColorPalette(env.DB, guildId, id, version);
  return result ? jsonResponse(result) : errorResponse(409, 'That palette changed or was removed. Reload the library and try again.', 'PALETTE_CHANGED');
}