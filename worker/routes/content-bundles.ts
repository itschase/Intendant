import { parseContentBundleDraft, type ContentBundle } from '../../shared/content-bundles';
import { fetchDiscordGuildLiveContext, type FetchLike } from '../lib/discord-api';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { buildDestinationChannelsForViewer } from '../lib/publisher';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^bundle_[0-9a-f-]{36}$/.test(value);
const validVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < Number.MAX_SAFE_INTEGER;
type BundleRow = { id: string; version: number; bundle_json: string; updated_at: string };

async function authorize(request: Request, env: Env, guildId: string, fetcher: FetchLike) {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (request.method !== 'GET') {
    if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
    if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
      return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
    }
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  return authz.ok ? { userId: auth.session.user_id, guild: authz.guild } : authz.response;
}

function mapBundle(row: BundleRow): ContentBundle {
  const draft = parseContentBundleDraft(JSON.parse(row.bundle_json));
  if (!draft) throw new Error('Invalid saved content bundle.');
  return { ...draft, id: row.id, version: row.version, updatedAt: row.updated_at };
}

const changed = () => errorResponse(409, 'This bundle changed or was removed. Reload and try again.', 'BUNDLE_VERSION_CONFLICT');

export async function handleContentBundleCollection(
  request: Request, env: Env, guildId: string, fetcher: FetchLike = fetch,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await authorize(request, env, guildId, fetcher);
  if (auth instanceof Response) return auth;
  if (request.method === 'GET' && new URL(request.url).searchParams.get('destinations') === '1') {
    const context = await fetchDiscordGuildLiveContext(env, guildId, auth.userId, auth.guild, fetcher);
    if (context.status !== 'ok' || !context.guild || !context.channels) {
      return errorResponse(503, 'Could not verify Discord channels.', 'DISCORD_API_UNAVAILABLE');
    }
    const destinations = buildDestinationChannelsForViewer({
      guild: context.guild,
      botMember: context.botMember,
      channels: context.channels,
      threads: [],
      viewerUserId: auth.userId,
      viewerGuild: auth.guild,
      viewerMember: context.viewerMember,
    }).filter((channel) => channel.botCanSend);
    return jsonResponse({ destinations });
  }
  if (request.method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT id, version, bundle_json, updated_at FROM guild_content_bundles WHERE guild_id = ? ORDER BY updated_at DESC, id ASC LIMIT 50',
    ).bind(guildId).all<BundleRow>();
    return jsonResponse({ bundles: rows.results.map(mapBundle) });
  }

  const body = await request.json().catch(() => null);
  const draft = parseContentBundleDraft(body);
  if (!draft) return errorResponse(400, 'Add a title, a primary, and two to six distinct HTTPS content links.', 'INVALID_BUNDLE');
  const { id, version } = body as Record<string, unknown>;
  const now = new Date().toISOString();
  const json = JSON.stringify(draft);
  if (id != null || version != null) {
    if (!validId(id) || !validVersion(version)) return errorResponse(400, 'Select a saved bundle and version.', 'INVALID_BUNDLE');
    const result = await env.DB.prepare(
      'UPDATE guild_content_bundles SET version = version + 1, bundle_json = ?, updated_by_user_id = ?, updated_at = ? WHERE guild_id = ? AND id = ? AND version = ?',
    ).bind(json, auth.userId, now, guildId, id, version).run();
    if (result.meta.changes !== 1) return changed();
    return jsonResponse({ bundle: { ...draft, id, version: version + 1, updatedAt: now } });
  }

  const newId = 'bundle_' + crypto.randomUUID();
  const [, inserted] = await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO guilds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .bind(guildId, auth.guild.name, now, now),
    env.DB.prepare(
      'INSERT INTO guild_content_bundles (guild_id, id, version, bundle_json, updated_by_user_id, updated_at) SELECT ?, ?, 1, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM guild_content_bundles WHERE guild_id = ? LIMIT 1 OFFSET 49)',
    ).bind(guildId, newId, json, auth.userId, now, guildId),
  ]);
  if (inserted.meta.changes !== 1) return errorResponse(409, 'Delete a bundle before creating another. This server has 50 saved bundles.', 'BUNDLE_LIMIT');
  return jsonResponse({ bundle: { ...draft, id: newId, version: 1, updatedAt: now } }, { status: 201 });
}

export async function handleDeleteContentBundle(
  request: Request, env: Env, guildId: string, bundleId: string, fetcher: FetchLike = fetch,
): Promise<Response> {
  if (request.method !== 'DELETE') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await authorize(request, env, guildId, fetcher);
  if (auth instanceof Response) return auth;
  const rawVersion = new URL(request.url).searchParams.get('version') ?? '';
  const version = /^\d+$/.test(rawVersion) ? Number(rawVersion) : NaN;
  if (!validId(bundleId) || !validVersion(version)) return errorResponse(400, 'Select a saved bundle and version.', 'INVALID_BUNDLE');
  const result = await env.DB.prepare(
    'DELETE FROM guild_content_bundles WHERE guild_id = ? AND id = ? AND version = ?',
  ).bind(guildId, bundleId, version).run();
  return result.meta.changes === 1 ? jsonResponse({ ok: true }) : changed();
}