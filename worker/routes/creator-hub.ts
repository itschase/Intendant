import { publishCreatorHubCompanion, publishCreatorHubMessage, retryCreatorHubRetirement } from '../lib/creator-hub-publication';
import { socialPlatformColor } from '../../shared/social-platform-colors';
import { parseCreatorFeedSource, supportsCreatorPublicAvatar } from '../../shared/creator-feed-sources';
import { creatorFeedConnectionReady, creatorFeedEnvForGuild, refreshCreatorFeed, repairCreatorMedia } from '../lib/creator-feed-provider';
import { refreshPublicCreatorAvatar } from '../lib/creator-public-avatar';
import { readCreatorArtworkSource } from '../lib/creator-artwork-source';
import { bindCreatorHubPublication, readCreatorHubRefresh, runCreatorHubRefresh, setCreatorHubRefresh, updateBoundCreatorHub } from '../lib/creator-hub-refresh';
import { emptyCreatorHub, emptyCreatorSection, MAX_CREATOR_CARDS, hasCreatorRefreshSource, validateCreatorHub, type CreatorSection } from '../../shared/creator-hub';
import type { FetchLike } from '../lib/discord-api';
import { applyCreatorPostArtwork, creatorOverlayRef } from '../lib/creator-post-artwork';
import { resolveWorkerAppOrigin } from '../lib/publisher';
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
      if (count > 256 * 1024) throw new Error('Body exceeds limit.');
      input += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function handleCreatorHub(request: Request, env: Env, guildId: string, fetcher: FetchLike = fetch): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  if (!['GET', 'PUT', 'POST'].includes(request.method)) return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (request.method !== 'GET') {
    if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
    if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
      return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
    }
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  if (request.method === 'GET') {
    const [row, refresh] = await Promise.all([
      env.DB.prepare('SELECT version, hub_json FROM creator_hubs WHERE guild_id = ?').bind(guildId).first<{ version: number; hub_json: string }>(),
      readCreatorHubRefresh(env.DB, guildId),
    ]);
    return jsonResponse(row ? { hub: validateCreatorHub(JSON.parse(row.hub_json)), version: row.version, refresh }
      : { hub: emptyCreatorHub, version: 0, refresh });
  }

  if (request.method === 'POST') {
    let input: { action?: unknown; url?: unknown; enabled?: unknown; publicationId?: unknown; version?: unknown; cadenceDays?: unknown; section?: unknown; channelId?: unknown; expectedPublicationId?: unknown } | null;
    try { input = await boundedJson(request) as typeof input; } catch { input = null; }
    if (input?.action === 'resolve' && typeof input.url === 'string') {
      const source = parseCreatorFeedSource(input.url);
      if (!source) return errorResponse(400, 'Enter a supported profile URL, not a post URL.', 'CREATOR_SOURCE_INVALID');
      const feedEnv = creatorFeedEnvForGuild(env, guildId);
      const connected = creatorFeedConnectionReady(source.platform, feedEnv, source);
      const section: CreatorSection = { ...emptyCreatorSection(), accent: socialPlatformColor(source.platform), platform: source.platform, handle: source.handle, profileUrl: source.url, mode: connected ? 'automatic' : 'links' };
      if (!connected) {
        if (supportsCreatorPublicAvatar(source.platform)) {
          const avatarUrl = await refreshPublicCreatorAvatar(env, guildId, source, resolveWorkerAppOrigin(request.url, env), fetcher);
          section.refreshPublicAvatar = true;
          if (avatarUrl) section.avatarUrl = avatarUrl;
        }
        return jsonResponse({ section: validateCreatorHub({ title: 'Creator Hub', sections: [section] }).sections[0] });
      }
      const result = await refreshCreatorFeed(source.url, fetcher, undefined, feedEnv);
      if (result.status !== 'ok' && source.platform === 'Instagram') {
        // The public profile link is still useful if Meta access needs reconnecting.
        return jsonResponse({ section: validateCreatorHub({
          title: 'Creator Hub', sections: [{ ...section, mode: 'links' }],
        }).sections[0] });
      }
      if (result.status !== 'ok') return errorResponse(502, result.message, 'CREATOR_SOURCE_UNAVAILABLE');
      const normal = (value: string, max: number) => Array.from(value, c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c).join('').trim().slice(0, max);
      const resolved: CreatorSection = { ...section, displayName: normal(result.profile.label, 80), ...(result.profile.avatarUrl && { avatarUrl: result.profile.avatarUrl }),
        cards: result.posts.slice(0, MAX_CREATOR_CARDS).map(post => ({ title: normal(post.title, 80) || 'New video', description: '', url: post.url, buttonLabel: source.platform === 'Instagram' ? 'Open post' : 'Watch', ...(post.imageUrl && { imageUrl: post.imageUrl }) })) };
      return jsonResponse({ section: validateCreatorHub({ title: 'Creator Hub', sections: [resolved] }).sections[0] });
    }
    if (input?.action === 'repair-media') {
      const section = input.section as { profileUrl?: unknown; cards?: unknown } | null;
      if (typeof section?.profileUrl !== 'string' || !parseCreatorFeedSource(section.profileUrl) ||
          !Array.isArray(section.cards) || section.cards.length > MAX_CREATOR_CARDS) {
        return errorResponse(400, 'Choose a supported profile and up to three posts to repair.', 'CREATOR_MEDIA_INVALID');
      }
      const cards = section.cards.flatMap((item: unknown) => {
        const card = item as { url?: unknown; imageUrl?: unknown } | null;
        return typeof card?.url === 'string' && card.url.length <= 500 ? [{
          url: card.url, ...(typeof card.imageUrl === 'string' && card.imageUrl.length <= 500 && { imageUrl: card.imageUrl }),
        }] : [];
      });
      const parsed = parseCreatorFeedSource(section.profileUrl);
      const feedEnv = creatorFeedEnvForGuild(env, guildId);
      if (parsed && supportsCreatorPublicAvatar(parsed.platform) && !creatorFeedConnectionReady(parsed.platform, feedEnv, parsed)) {
        const avatarUrl = await refreshPublicCreatorAvatar(env, guildId, parsed, resolveWorkerAppOrigin(request.url, env), fetcher);
        return avatarUrl ? jsonResponse({ avatarUrl, cards: [], refreshPublicAvatar: true })
          : errorResponse(422, parsed.platform + ' did not return a public profile photo. The existing image was kept.', 'CREATOR_MEDIA_UNAVAILABLE');
      }
      const result = await repairCreatorMedia(section.profileUrl, cards, fetcher, feedEnv);
      if (!result?.avatarUrl && !result?.cards.length) {
        return errorResponse(422, 'No verified media was available. Existing images were kept.', 'CREATOR_MEDIA_UNAVAILABLE');
      }
      return jsonResponse(result);
    }
    if (input?.action === 'artwork-source' && typeof input.url === 'string') {
      return await readCreatorArtworkSource(input.url, fetcher) ??
        errorResponse(422, 'This provider image is unavailable for editing. Upload an image instead.', 'CREATOR_ARTWORK_UNAVAILABLE');
    }
    if (input?.action === 'update-publication' && typeof input.version === 'number' && Number.isSafeInteger(input.version) && input.version > 0) {
      const result = await updateBoundCreatorHub(env, guildId, input.version, fetcher);
      if (result === 'companion-failed') return errorResponse(502, 'Could not update the second Discord message. The primary was kept. If you removed all companion profiles, use Replace Discord message.', 'CREATOR_COMPANION_UPDATE_FAILED');
      if (result !== 'updated') return errorResponse(result === 'failed' ? 502 : 409, result === 'failed' ? 'Discord could not update the message. No new message was sent.' : 'Reload the hub and check that the original Discord message is still linked.', 'CREATOR_UPDATE_UNAVAILABLE');
      return jsonResponse({ refresh: await readCreatorHubRefresh(env.DB, guildId) });
    }
    if (input?.action === 'refresh-now') {
      const now = Date.now();
      const report = await runCreatorHubRefresh(env, fetcher, now, now, guildId);
      if (!report.checked) return errorResponse(409, 'Save an automatic profile or wait at least 15 minutes between checks.', 'CREATOR_REFRESH_NOT_READY');
      const row = await env.DB.prepare('SELECT version, hub_json FROM creator_hubs WHERE guild_id = ?').bind(guildId).first<{ version: number; hub_json: string }>();
      if (!row) return errorResponse(404, 'Creator Hub not found.', 'NOT_FOUND');
      return jsonResponse({ hub: validateCreatorHub(JSON.parse(row.hub_json)), version: row.version, refresh: await readCreatorHubRefresh(env.DB, guildId) });
    }
    if (input?.action === 'set-refresh' && typeof input.enabled === 'boolean') {
      if (input.enabled) {
        const saved = await env.DB.prepare('SELECT hub_json FROM creator_hubs WHERE guild_id = ?').bind(guildId).first<{ hub_json: string }>();
        if (!saved || !validateCreatorHub(JSON.parse(saved.hub_json)).sections.some(hasCreatorRefreshSource)) {
          return errorResponse(400, 'Save at least one automatic profile or public photo before turning on daily updates.', 'CREATOR_SOURCE_REQUIRED');
        }
      }
      const cadence = input.cadenceDays;
      if (cadence !== undefined && cadence !== 1 && cadence !== 3 && cadence !== 7) return errorResponse(400, 'Choose daily, every three days, or weekly.', 'CREATOR_CADENCE_INVALID');
      const refresh = await setCreatorHubRefresh(env.DB, guildId, input.enabled, Date.now(), cadence);
      return refresh ? jsonResponse({ refresh }) : errorResponse(409, 'A refresh is already running. Try again shortly.', 'CREATOR_REFRESH_BUSY');
    }
    if (input?.action === 'publish-companion') {
      if (typeof input.version !== 'number' || !Number.isSafeInteger(input.version) || input.version < 1 ||
          typeof input.expectedPublicationId !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(input.expectedPublicationId)) {
        return errorResponse(400, 'Reload the linked Hub before posting its second message.', 'CREATOR_PUBLISH_INVALID');
      }
      const posted = await publishCreatorHubCompanion(env, {
        guildId, version: input.version, expectedPublicationId: input.expectedPublicationId, fetcher,
        appOrigin: resolveWorkerAppOrigin(request.url, env), viewerGuild: authz.guild, actorUserId: auth.session.user_id,
        actorLabel: auth.session.global_name ?? auth.session.username,
      });
      if (!posted.ok) return errorResponse(posted.status, posted.error, posted.code);
      const main = await updateBoundCreatorHub(env, guildId, input.version, fetcher,
        { expectedPublicationId: input.expectedPublicationId, preservePrimary: true });
      return jsonResponse({ refresh: await readCreatorHubRefresh(env.DB, guildId), mainUpdated: main === 'updated' });
    }
    if (input?.action === 'publish' || input?.action === 'retry-retirement') {
      const actor = { viewerGuild: authz.guild, actorUserId: auth.session.user_id, actorLabel: auth.session.global_name ?? auth.session.username };
      if (input.action === 'publish' && (typeof input.channelId !== 'string' || !isValidSnowflake(input.channelId) ||
          typeof input.version !== 'number' || !Number.isSafeInteger(input.version) || input.version < 1 ||
          !(input.expectedPublicationId === null || (typeof input.expectedPublicationId === 'string' &&
            /^[A-Za-z0-9_-]{1,120}$/.test(input.expectedPublicationId))))) {
        return errorResponse(400, 'Choose a Discord channel and reload the saved Hub before publishing.', 'CREATOR_PUBLISH_INVALID');
      }
      const result = input.action === 'retry-retirement'
        ? await retryCreatorHubRetirement(env, guildId, actor, fetcher)
        : await publishCreatorHubMessage(env, {
          ...actor, guildId, fetcher, appOrigin: resolveWorkerAppOrigin(request.url, env),
          channelId: input.channelId as string, version: input.version as number, expectedPublicationId: input.expectedPublicationId as string | null,
        });
      if (!result.ok) return errorResponse(result.status, result.error, result.code);
      return jsonResponse({ retired: result.retired, cleanupPending: result.cleanupPending, ...(result.restored && { restored: true }), refresh: await readCreatorHubRefresh(env.DB, guildId) });
    }
    if (input?.action === 'bind-publication' && typeof input.publicationId === 'string' && input.publicationId.length <= 120) {
      const bound = await bindCreatorHubPublication(env.DB, guildId, input.publicationId, auth.session.user_id);
      if (!bound) return errorResponse(409, 'This message could not be linked for automatic updates.', 'CREATOR_PUBLICATION_NOT_BOUND');
      return jsonResponse({ refresh: await readCreatorHubRefresh(env.DB, guildId) });
    }
    return errorResponse(400, 'This Creator Hub action is not available.', 'INVALID_CREATOR_ACTION');
  }

  const appOrigin = resolveWorkerAppOrigin(request.url, env);
  let hub;
  let version;
  try {
    const input = await boundedJson(request) as { hub: unknown; version: number } | null;
    if (!input || !Number.isSafeInteger(input.version) || input.version < 0 || input.version >= Number.MAX_SAFE_INTEGER) {
      throw new Error('Invalid revision.');
    }
    version = input.version;
    hub = validateCreatorHub(input.hub);
    const feedEnv = creatorFeedEnvForGuild(env, guildId);
    for (const section of hub.sections) {
      if (section.postArtwork && !creatorOverlayRef(section.postArtwork.overlayUrl, appOrigin)) {
        throw new Error('Choose a logo layer uploaded through this Creator Hub.');
      }
      if (section.mode !== 'automatic') continue;
      const source = parseCreatorFeedSource(section.profileUrl);
      if (source?.platform === 'Instagram' && !creatorFeedConnectionReady('Instagram', feedEnv, source)) {
        throw new Error('Automatic Instagram posts are not connected for this profile in this server.');
      }
    }
  } catch (error) {
    return errorResponse(400, error instanceof SyntaxError ? 'Invalid JSON.' :
      error instanceof Error ? error.message : 'Invalid creator hub.', 'INVALID_CREATOR_HUB');
  }

  const now = new Date().toISOString();
  const actor = auth.session.user_id;
  // Initial insert is separately guarded; a stale write can never replace an existing hub.
  if (version === 0) {
    await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, now);
  }
  let previous: ReturnType<typeof validateCreatorHub> | undefined;
  if (version > 0 && hub.sections.some(section => section.postArtwork)) {
    const row = await env.DB.prepare('SELECT version, hub_json FROM creator_hubs WHERE guild_id = ?').bind(guildId)
      .first<{ version: number; hub_json: string }>();
    if (!row || row.version !== version) return errorResponse(409, 'This hub changed or is refreshing. Reload before saving.', 'CREATOR_HUB_CONFLICT');
    previous = validateCreatorHub(JSON.parse(row.hub_json));
  }
  let artworkPending = false;
  const sections: CreatorSection[] = [];
  for (const section of hub.sections) {
    if (section.postArtwork) {
      const result = await applyCreatorPostArtwork(env, guildId, appOrigin, section, fetcher, actor,
        previous?.sections.find(old => old.profileUrl === section.profileUrl));
      sections.push(result.section);
      artworkPending ||= result.status === 'unavailable';
    } else {
      const clean = { ...section };
      delete clean.renderedPostArtwork;
      sections.push(clean);
    }
  }
  hub = { ...hub, sections };
  const serialized = JSON.stringify(hub);
  const result = version === 0
    ? await env.DB.prepare('INSERT INTO creator_hubs (guild_id, version, hub_json, updated_by_user_id, updated_at) VALUES (?, 1, ?, ?, ?) ON CONFLICT(guild_id) DO NOTHING')
        .bind(guildId, serialized, actor, now).run()
    : await env.DB.prepare('UPDATE creator_hubs SET hub_json = ?, version = version + 1, updated_by_user_id = ?, updated_at = ? WHERE guild_id = ? AND version = ? AND NOT EXISTS (SELECT 1 FROM creator_hub_refresh WHERE guild_id = ? AND lease_until_ms > ?)')
        .bind(serialized, actor, now, guildId, version, guildId, Date.now()).run();
  if (result.meta.changes !== 1) return errorResponse(409, 'This hub changed or is refreshing. Reload before saving.', 'CREATOR_HUB_CONFLICT');
  let refresh = await readCreatorHubRefresh(env.DB, guildId);
  if (!refresh && hub.sections.some(hasCreatorRefreshSource)) refresh = await setCreatorHubRefresh(env.DB, guildId, true);
  return jsonResponse({ hub, version: version + 1, refresh, ...(artworkPending && { artworkPending }) });
}
