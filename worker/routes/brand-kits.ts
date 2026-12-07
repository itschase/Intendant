import { isBrandId, isBrandSurface, isBrandTarget, isBrandVersion, parseBrandKit, parseBrandOverrides } from '../../shared/brand-kits';
import { createBrandKit, getBrandPlacement, getBrandVersions, getBrandWorkspace, removeBrandPlacement, saveBrandPlacement, saveBrandRevision,
  upgradeBrandPlacements, type PlacementKey } from '../lib/brand-kits';
import type { FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

function placementKey(value: unknown): PlacementKey | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { surface, target, generation } = value as Record<string, unknown>;
  return isBrandSurface(surface) && isBrandTarget(target) && typeof generation === 'number'
    && Number.isSafeInteger(generation) && generation >= 0 && generation < 1_000_000 ? { surface, target, generation } : null;
}

async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let bytes = 0, json = '';
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) return JSON.parse(json + decoder.decode());
      bytes += result.value.byteLength;
      if (bytes > 8192) { await reader.cancel(); return null; }
      json += decoder.decode(result.value, { stream: true });
    }
  } catch { return null; }
  finally { reader.releaseLock(); }
}

const invalid = () => errorResponse(400, 'Check the brand kit settings and try again.', 'INVALID_BRAND_KIT');
const conflict = () => errorResponse(409, 'That version or placement changed, or the library is full. Reload and try again.', 'BRAND_KIT_CONFLICT');

export async function handleBrandKits(request: Request, env: Env, guildId: string, fetcher: FetchLike): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (request.method === 'POST' && (!verifySameOrigin(request, env) || !await verifyCsrfHeader(request, auth.session.csrf_token_hash)))
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    if (params.has('surface') || params.has('target')) {
      const surface = params.get('surface'), target = params.get('target');
      if (!isBrandSurface(surface) || !isBrandTarget(target)) return invalid();
      return jsonResponse({ placement: await getBrandPlacement(env.DB, guildId, surface, target) });
    }
    if (params.has('kit')) {
      const id = params.get('kit');
      if (!isBrandId(id)) return invalid();
      return jsonResponse({ versions: await getBrandVersions(env.DB, guildId, id) });
    }
    return jsonResponse({ ...await getBrandWorkspace(env.DB, guildId), canEdit: access.guild.owner });
  }
  if (!access.guild.owner) return errorResponse(403, 'Only the server owner can change brand kits.', 'OWNER_REQUIRED');
  const body = await readBody(request);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid();
  const { action, draft, kitId, version, target, overrides, targets } = body as Record<string, unknown>;
  if (action === 'create' || action === 'revise') {
    const parsed = parseBrandKit(draft);
    if (!parsed) return invalid();
    const actor = auth.session.user_id;
    if (action === 'create') {
      await ensureGuildParentRow(env.DB, guildId, access.guild.name, access.guild.icon ?? null, new Date().toISOString());
      const kit = await createBrandKit(env.DB, guildId, actor, parsed);
      return kit ? jsonResponse({ kit }, { status: 201 }) : conflict();
    }
    if (!isBrandId(kitId) || !isBrandVersion(version)) return invalid();
    const kit = await saveBrandRevision(env.DB, guildId, actor, kitId, version, parsed);
    return kit ? jsonResponse({ kit }) : conflict();
  }
  if (action === 'remove' || action === 'assign') {
    const key = placementKey(target);
    if (!key) return invalid();
    if (action === 'remove') {
      if (!key.generation) return invalid();
      return await removeBrandPlacement(env.DB, guildId, key) ? jsonResponse({ saved: true }) : conflict();
    }
    const parsed = parseBrandOverrides(overrides);
    if (!isBrandId(kitId) || !isBrandVersion(version) || !parsed) return invalid();
    return await saveBrandPlacement(env.DB, guildId, key, kitId, version, parsed) ? jsonResponse({ saved: true }) : conflict();
  }
  if (action === 'upgrade') {
    if (!isBrandId(kitId) || !isBrandVersion(version) || !Array.isArray(targets) || targets.length < 1 || targets.length > 12) return invalid();
    const keys: PlacementKey[] = [];
    const seen = new Set<string>();
    for (const value of targets) {
      const key = placementKey(value);
      if (!key?.generation) return invalid();
      const id = key.surface + ':' + key.target;
      if (seen.has(id)) return invalid();
      seen.add(id);
      keys.push(key);
    }
    return jsonResponse(await upgradeBrandPlacements(env.DB, guildId, kitId, version, keys));
  }
  return invalid();
}
