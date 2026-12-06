import type {
  AppearanceAvatarFrame,
  AppearanceBackgroundPattern,
  AppearancePresetId,
  AppearanceProfileEffect,
  AppearanceSurfaceStyle,
  BotProfileFieldOutcome,
  GuildAppearanceResponse,
  GuildAppearanceSettings,
} from '../../shared/types';
import { getAuthorizedGuildRecord, insertAuditEventIdempotent } from '../lib/db';
import {
  buildGuildBannerCdnUrl,
  buildGuildIconCdnUrl,
  buildGuildMemberAvatarCdnUrl,
  buildGuildMemberBannerCdnUrl,
  buildGuildSplashCdnUrl,
  fetchDiscordGuildLiveContext,
  inspectBotInstallation,
  patchBotGuildProfile,
  patchBotMemberNickname,
  type FetchLike,
} from '../lib/discord-api';
import {
  ensureGuildParentRow,
  listGuildMediaAssets,
  listSenderProfiles,
} from '../lib/embeds-store';
import {
  errorResponse,
  isValidSnowflake,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import { inspectUploadedImageData } from '../lib/media-safety';
import { resolveWorkerAppOrigin } from '../lib/publisher';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const VALID_PRESETS = new Set<AppearancePresetId>([
  'neutral_graphite',
  'charcoal_contrast',
  'obsidian_border',
  'warm_ash',
]);
const VALID_SURFACES = new Set<AppearanceSurfaceStyle>(['solid', 'subtle_grid', 'framed']);
const VALID_PATTERNS = new Set<AppearanceBackgroundPattern>(['none', 'dot_matrix', 'hairline_grid']);
const VALID_FRAMES = new Set<AppearanceAvatarFrame>(['rounded', 'square_bordered', 'ring_subtle']);
const VALID_EFFECTS = new Set<AppearanceProfileEffect>(['none', 'subtle_sheen', 'status_pulse']);

interface RawAppearanceRow {
  guild_id: string;
  version: number;
  preset_id: AppearancePresetId;
  surface_style: AppearanceSurfaceStyle;
  background_pattern: AppearanceBackgroundPattern;
  custom_background_url: string | null;
  avatar_frame: AppearanceAvatarFrame;
  profile_effect: AppearanceProfileEffect;
  reduced_motion_fallback: number;
  updated_by_user_id: string | null;
  updated_at: string;
}

interface RawBotProfileRow {
  guild_id: string;
  nick: string | null;
  bio: string | null;
  avatar_hash: string | null;
  banner_hash: string | null;
  verified_at: string | null;
  field_outcomes_json: string | null;
  updated_at: string;
}

function defaultAppearanceSettings(guildId: string, nowIso = new Date().toISOString()): GuildAppearanceSettings {
  return {
    guildId,
    version: 1,
    presetId: 'neutral_graphite',
    surfaceStyle: 'solid',
    backgroundPattern: 'none',
    customBackgroundUrl: null,
    avatarFrame: 'rounded',
    profileEffect: 'none',
    reducedMotionFallback: true,
    updatedByUserId: null,
    updatedAt: nowIso,
  };
}

function validateSafeBackgroundAssetUrl(raw: unknown): string | null | 'INVALID' {
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return 'INVALID';
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 300) return 'INVALID';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return 'INVALID';
  }
  if (parsed.protocol !== 'https:') return 'INVALID';
  if (/\.svg(?:$|\?)/i.test(parsed.pathname)) return 'INVALID';
  return parsed.toString();
}

async function getStoredAppearance(db: D1Database, guildId: string): Promise<GuildAppearanceSettings> {
  const row = await db
    .prepare(
      `SELECT guild_id, version, preset_id, surface_style, background_pattern,
              custom_background_url, avatar_frame, profile_effect,
              reduced_motion_fallback, updated_by_user_id, updated_at
       FROM guild_appearance_settings
       WHERE guild_id = ?`,
    )
    .bind(guildId)
    .first<RawAppearanceRow>();

  if (!row) return defaultAppearanceSettings(guildId);

  return {
    guildId: row.guild_id,
    version: row.version,
    presetId: VALID_PRESETS.has(row.preset_id) ? row.preset_id : 'neutral_graphite',
    surfaceStyle: VALID_SURFACES.has(row.surface_style) ? row.surface_style : 'solid',
    backgroundPattern: VALID_PATTERNS.has(row.background_pattern) ? row.background_pattern : 'none',
    customBackgroundUrl: row.custom_background_url,
    avatarFrame: VALID_FRAMES.has(row.avatar_frame) ? row.avatar_frame : 'rounded',
    profileEffect: VALID_EFFECTS.has(row.profile_effect) ? row.profile_effect : 'none',
    reducedMotionFallback: row.reduced_motion_fallback === 1,
    updatedByUserId: row.updated_by_user_id,
    updatedAt: row.updated_at,
  };
}

async function getStoredBotProfile(db: D1Database, guildId: string): Promise<RawBotProfileRow | null> {
  return db
    .prepare(
      `SELECT guild_id, nick, bio, avatar_hash, banner_hash, verified_at, field_outcomes_json, updated_at
       FROM guild_bot_profiles
       WHERE guild_id = ?`,
    )
    .bind(guildId)
    .first<RawBotProfileRow>();
}

async function buildAppearanceResponse(params: {
  requestUrl: string;
  env: Env;
  guildId: string;
  authzGuild: { name: string; icon: string | null; banner?: string | null; splash?: string | null; reason: 'owner' | 'administrator' | 'manage_guild' };
  viewerUserId: string;
  fetcher: FetchLike;
  partialGuild: import('../types').DiscordPartialGuild;
}): Promise<GuildAppearanceResponse> {
  const { requestUrl, env, guildId, viewerUserId, fetcher, partialGuild } = params;
  const appOrigin = resolveWorkerAppOrigin(requestUrl, env);

  const [storedGuild, settings, storedBotProfile, context, botInspection, senderProfiles, mediaAssets, webhookOptionRows] =
    await Promise.all([
      getAuthorizedGuildRecord(env.DB, guildId),
      getStoredAppearance(env.DB, guildId),
      getStoredBotProfile(env.DB, guildId),
      fetchDiscordGuildLiveContext(env, guildId, viewerUserId, partialGuild, fetcher),
      inspectBotInstallation(env, guildId, fetcher),
      listSenderProfiles(env.DB, guildId),
      listGuildMediaAssets(env.DB, guildId, appOrigin),
      env.DB.prepare('SELECT id, name FROM guild_webhooks WHERE guild_id = ? ORDER BY updated_at DESC')
        .bind(guildId).all<{ id: string; name: string }>(),
    ]);

  const iconHash = context.guild?.icon ?? storedGuild?.icon_hash ?? partialGuild.icon;
  const bannerHash = context.guild?.banner ?? storedGuild?.banner_hash ?? partialGuild.banner ?? null;
  const splashHash = context.guild?.splash ?? storedGuild?.splash_hash ?? partialGuild.splash ?? null;

  const canEditBotProfile =
    botInspection.installationStatus === 'installed' && botInspection.hasAdministratorGrant === true;

  const botClientId = env.DISCORD_CLIENT_ID ?? '';
  const liveNick = context.botMember?.nick ?? storedBotProfile?.nick ?? null;
  const liveBio = context.botMember?.bio ?? storedBotProfile?.bio ?? null;
  const liveAvatarHash = context.botMember?.avatar ?? storedBotProfile?.avatar_hash ?? null;
  const liveBannerHash = context.botMember?.banner ?? storedBotProfile?.banner_hash ?? null;
  let lastFieldOutcomes: Record<string, BotProfileFieldOutcome> | null = null;
  if (storedBotProfile?.field_outcomes_json) {
    try {
      lastFieldOutcomes = JSON.parse(storedBotProfile.field_outcomes_json) as Record<
        string,
        BotProfileFieldOutcome
      >;
    } catch {
      lastFieldOutcomes = null;
    }
  }

  return {
    guild: {
      id: guildId,
      name: context.guild?.name ?? storedGuild?.name ?? partialGuild.name,
      iconHash,
      bannerHash,
      splashHash,
      authorityReason: params.authzGuild.reason,
      installationStatus: botInspection.installationStatus,
      diagnosticStatus: botInspection.diagnosticStatus,
      diagnosticsEnabled: storedGuild?.diagnostics_enabled !== 0,
      lastDiagnosticAt: storedGuild?.last_diagnostic_at ?? null,
      lastSuccessfulCheckAt: storedGuild?.last_successful_diagnostic_at ?? null,
    },
    settings,
    discordAssets: {
      iconUrl: buildGuildIconCdnUrl(guildId, iconHash),
      bannerUrl: buildGuildBannerCdnUrl(guildId, bannerHash),
      splashUrl: buildGuildSplashCdnUrl(guildId, splashHash),
      iconAnimated: Boolean(iconHash?.startsWith('a_')),
      bannerAnimated: Boolean(bannerHash?.startsWith('a_')),
    },
    botNickname: {
      current: liveNick,
      editable: canEditBotProfile,
      reason: canEditBotProfile
        ? 'Verified Administrator lets authorized managers preview and update Intendant’s server profile via Discord PATCH /guilds/{id}/members/@me.'
        : 'Bot must be installed with verified Administrator before updating Intendant’s Discord server profile.',
    },
    botProfile: {
      nick: liveNick,
      bio: liveBio,
      avatarUrl: buildGuildMemberAvatarCdnUrl(guildId, botClientId, liveAvatarHash),
      bannerUrl: buildGuildMemberBannerCdnUrl(guildId, botClientId, liveBannerHash),
      editable: canEditBotProfile,
      reason: canEditBotProfile
        ? 'Verified Administrator lets authorized managers update Intendant’s server nickname, bio, avatar, and banner with live Discord read-back.'
        : 'Bot must be installed with verified Administrator before updating Intendant’s Discord server profile.',
      endpointNote:
        'Calls Discord PATCH /guilds/{id}/members/@me and verifies via GET /guilds/{id}/members/{botId}. Nicknames apply across servers; server-specific avatar, banner, and bio depend on Discord bot entitlement support.',
      verifiedAt: storedBotProfile?.verified_at ?? null,
      lastFieldOutcomes,
    },
    senderProfiles,
    mediaAssets,
    webhookOptions: webhookOptionRows.results,
    discordFieldNotice:
      'Discord Server & Bot Profile changes call Discord directly; Webhook & Sender Identities configure webhook posting personas; Intendant Workspace Styling affects only this dashboard.',
  };
}

export async function handleGetGuildAppearance(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const resp = await buildAppearanceResponse({
    requestUrl: request.url,
    env,
    guildId,
    authzGuild: { ...authz.guild, reason: authz.reason as 'owner' | 'administrator' | 'manage_guild' },
    viewerUserId: auth.session.user_id,
    fetcher,
    partialGuild: authz.guild,
  });

  return jsonResponse(resp);
}

async function resolveGuildAssetDataUri(
  db: D1Database,
  guildId: string,
  assetId: string,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT content_type, data_base64 FROM guild_media_assets WHERE guild_id = ? AND id = ?`,
    )
    .bind(guildId, assetId)
    .first<{ content_type: string | null; data_base64: string | null }>();
  if (!row || !row.data_base64) return null;
  return `data:${row.content_type ?? 'image/png'};base64,${row.data_base64}`;
}

export async function handleUpdateGuildAppearance(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }
  if (!verifySameOrigin(request, env)) {
    return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  }
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }

  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  const nowIso = new Date().toISOString();
  const actorLabel = auth.session.global_name ?? auth.session.username;
  await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, nowIso);

  // 1. Handle audited Discord bot server profile update (supports legacy botNickname or structured botProfile)
  if (
    Object.prototype.hasOwnProperty.call(body, 'botProfile') &&
    body.botProfile &&
    typeof body.botProfile === 'object' &&
    !Array.isArray(body.botProfile)
  ) {
    const botInspection = await inspectBotInstallation(env, guildId, fetcher);
    if (botInspection.installationStatus !== 'installed' || botInspection.hasAdministratorGrant !== true) {
      return errorResponse(
        409,
        'Discord must verify Administrator before Intendant can modify its server profile.',
        'BOT_ADMINISTRATOR_REQUIRED',
      );
    }

    const rawProfile = body.botProfile as Record<string, unknown>;
    const patch: {
      nick?: string | null;
      bio?: string | null;
      avatarDataUri?: string | null;
      bannerDataUri?: string | null;
    } = {};

    if (Object.prototype.hasOwnProperty.call(rawProfile, 'nick')) {
      if (rawProfile.nick !== null && typeof rawProfile.nick !== 'string') {
        return errorResponse(400, 'Invalid bot nickname.', 'INVALID_NICKNAME');
      }
      patch.nick =
        rawProfile.nick === null || rawProfile.nick.trim() === ''
          ? null
          : rawProfile.nick.trim().slice(0, 32);
    }

    if (Object.prototype.hasOwnProperty.call(rawProfile, 'bio')) {
      if (rawProfile.bio !== null && typeof rawProfile.bio !== 'string') {
        return errorResponse(400, 'Invalid bot server bio.', 'INVALID_BIO');
      }
      patch.bio =
        rawProfile.bio === null || rawProfile.bio.trim() === ''
          ? null
          : rawProfile.bio.trim().slice(0, 190);
    }

    if (typeof rawProfile.avatarAssetId === 'string' && rawProfile.avatarAssetId.trim()) {
      const resolved = await resolveGuildAssetDataUri(env.DB, guildId, rawProfile.avatarAssetId.trim());
      if (!resolved) {
        return errorResponse(400, 'Selected avatar asset was not found or has no uploaded binary image.', 'INVALID_MEDIA');
      }
      patch.avatarDataUri = resolved;
    } else if (Object.prototype.hasOwnProperty.call(rawProfile, 'avatarDataUri')) {
      if (rawProfile.avatarDataUri === null || rawProfile.avatarDataUri === '') {
        patch.avatarDataUri = null;
      } else if (typeof rawProfile.avatarDataUri === 'string') {
        const inspected = inspectUploadedImageData(rawProfile.avatarDataUri);
        if (!inspected.ok) return errorResponse(400, inspected.error, 'INVALID_MEDIA');
        patch.avatarDataUri = inspected.image.dataUri;
      } else {
        return errorResponse(400, 'Invalid avatar image payload.', 'INVALID_MEDIA');
      }
    }

    if (typeof rawProfile.bannerAssetId === 'string' && rawProfile.bannerAssetId.trim()) {
      const resolved = await resolveGuildAssetDataUri(env.DB, guildId, rawProfile.bannerAssetId.trim());
      if (!resolved) {
        return errorResponse(400, 'Selected banner asset was not found or has no uploaded binary image.', 'INVALID_MEDIA');
      }
      patch.bannerDataUri = resolved;
    } else if (Object.prototype.hasOwnProperty.call(rawProfile, 'bannerDataUri')) {
      if (rawProfile.bannerDataUri === null || rawProfile.bannerDataUri === '') {
        patch.bannerDataUri = null;
      } else if (typeof rawProfile.bannerDataUri === 'string') {
        const inspected = inspectUploadedImageData(rawProfile.bannerDataUri);
        if (!inspected.ok) return errorResponse(400, inspected.error, 'INVALID_MEDIA');
        patch.bannerDataUri = inspected.image.dataUri;
      } else {
        return errorResponse(400, 'Invalid banner image payload.', 'INVALID_MEDIA');
      }
    }

    const result = await patchBotGuildProfile(env, guildId, patch, fetcher);
    if (!result.ok) {
      return errorResponse(result.status >= 400 ? result.status : 502, result.message, 'DISCORD_WRITE_FAILED');
    }

    const existingBot = await getStoredBotProfile(env.DB, guildId);
    const savedNick = patch.nick !== undefined ? (result.member?.nick ?? patch.nick) : existingBot?.nick ?? null;
    const savedBio = patch.bio !== undefined ? (result.member?.bio ?? null) : existingBot?.bio ?? null;
    const savedAvatarHash =
      patch.avatarDataUri !== undefined ? (result.member?.avatar ?? null) : existingBot?.avatar_hash ?? null;
    const savedBannerHash =
      patch.bannerDataUri !== undefined ? (result.member?.banner ?? null) : existingBot?.banner_hash ?? null;

    await env.DB.prepare(
      `INSERT INTO guild_bot_profiles (
         guild_id, nick, bio, avatar_hash, banner_hash, verified_at, field_outcomes_json, updated_by_user_id, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(guild_id) DO UPDATE SET
         nick = excluded.nick,
         bio = excluded.bio,
         avatar_hash = excluded.avatar_hash,
         banner_hash = excluded.banner_hash,
         verified_at = excluded.verified_at,
         field_outcomes_json = excluded.field_outcomes_json,
         updated_by_user_id = excluded.updated_by_user_id,
         updated_at = excluded.updated_at`,
    )
      .bind(
        guildId,
        savedNick,
        savedBio,
        savedAvatarHash,
        savedBannerHash,
        result.verifiedAt,
        JSON.stringify(result.fieldOutcomes),
        auth.session.user_id,
        nowIso,
      )
      .run();

    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(),
      guildId,
      interactionId: null,
      source: 'dashboard',
      action: 'appearance.bot_profile',
      actorUserId: auth.session.user_id,
      actorLabel,
      outcome: 'ok',
      summary: `Updated Intendant Discord server profile (${Object.keys(result.fieldOutcomes).join(', ')}).`,
      detail: { fieldOutcomes: result.fieldOutcomes, verifiedAt: result.verifiedAt },
      createdAt: nowIso,
    });
  } else if (Object.prototype.hasOwnProperty.call(body, 'botNickname')) {
    const botInspection = await inspectBotInstallation(env, guildId, fetcher);
    if (botInspection.installationStatus !== 'installed' || botInspection.hasAdministratorGrant !== true) {
      return errorResponse(
        409,
        'Discord must verify Administrator before Intendant can change its server nickname.',
        'BOT_ADMINISTRATOR_REQUIRED',
      );
    }
    const rawNick = body.botNickname;
    const nick =
      rawNick === null || rawNick === ''
        ? null
        : typeof rawNick === 'string'
          ? rawNick.trim().slice(0, 32)
          : null;
    if (rawNick !== null && typeof rawNick !== 'string') {
      return errorResponse(400, 'Invalid nickname string.', 'INVALID_NICKNAME');
    }
    const result = await patchBotMemberNickname(env, guildId, nick, fetcher);
    if (!result.ok) {
      return errorResponse(result.status >= 400 ? result.status : 502, result.message, 'DISCORD_WRITE_FAILED');
    }
    await env.DB.prepare(
      `INSERT INTO guild_bot_profiles (
         guild_id, nick, verified_at, field_outcomes_json, updated_by_user_id, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(guild_id) DO UPDATE SET
         nick = excluded.nick,
         verified_at = excluded.verified_at,
         field_outcomes_json = excluded.field_outcomes_json,
         updated_by_user_id = excluded.updated_by_user_id,
         updated_at = excluded.updated_at`,
    )
      .bind(
        guildId,
        result.nick,
        nowIso,
        JSON.stringify({
          nick: {
            status: 'updated',
            message: result.nick ? `Verified in Discord as "${result.nick}".` : 'Nickname cleared.',
          },
        }),
        auth.session.user_id,
        nowIso,
      )
      .run();

    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(),
      guildId,
      interactionId: null,
      source: 'dashboard',
      action: 'appearance.discord_nickname',
      actorUserId: auth.session.user_id,
      actorLabel,
      outcome: 'ok',
      summary: nick
        ? `Updated Intendant bot nickname in Discord to "${nick}".`
        : 'Cleared Intendant bot nickname override in Discord.',
      detail: { nick },
      createdAt: nowIso,
    });
  }

  // 2. Handle Intendant workspace styling only when workspace styling keys are supplied
  const hasWorkspacePatch = [
    'presetId',
    'surfaceStyle',
    'backgroundPattern',
    'customBackgroundUrl',
    'avatarFrame',
    'profileEffect',
    'reducedMotionFallback',
  ].some((k) => Object.prototype.hasOwnProperty.call(body, k));

  if (hasWorkspacePatch) {
    const existing = await getStoredAppearance(env.DB, guildId);
    const nextPreset =
      typeof body.presetId === 'string' && VALID_PRESETS.has(body.presetId as AppearancePresetId)
        ? (body.presetId as AppearancePresetId)
        : existing.presetId;
    const nextSurface =
      typeof body.surfaceStyle === 'string' && VALID_SURFACES.has(body.surfaceStyle as AppearanceSurfaceStyle)
        ? (body.surfaceStyle as AppearanceSurfaceStyle)
        : existing.surfaceStyle;
    const nextPattern =
      typeof body.backgroundPattern === 'string' && VALID_PATTERNS.has(body.backgroundPattern as AppearanceBackgroundPattern)
        ? (body.backgroundPattern as AppearanceBackgroundPattern)
        : existing.backgroundPattern;
    const nextFrame =
      typeof body.avatarFrame === 'string' && VALID_FRAMES.has(body.avatarFrame as AppearanceAvatarFrame)
        ? (body.avatarFrame as AppearanceAvatarFrame)
        : existing.avatarFrame;
    const nextEffect =
      typeof body.profileEffect === 'string' && VALID_EFFECTS.has(body.profileEffect as AppearanceProfileEffect)
        ? (body.profileEffect as AppearanceProfileEffect)
        : existing.profileEffect;
    const nextReducedMotion =
      typeof body.reducedMotionFallback === 'boolean'
        ? body.reducedMotionFallback
        : existing.reducedMotionFallback;

    let nextBgUrl = existing.customBackgroundUrl;
    if (Object.prototype.hasOwnProperty.call(body, 'customBackgroundUrl')) {
      const validated = validateSafeBackgroundAssetUrl(body.customBackgroundUrl);
      if (validated === 'INVALID') {
        return errorResponse(
          400,
          'Custom background URL must be a safe HTTPS image URL (SVG and non-HTTPS URLs are blocked).',
          'INVALID_ASSET_URL',
        );
      }
      nextBgUrl = validated;
    }

    const nextVersion = existing.version + 1;
    await env.DB.prepare(
      `INSERT INTO guild_appearance_settings (
         guild_id, version, preset_id, surface_style, background_pattern,
         custom_background_url, avatar_frame, profile_effect,
         reduced_motion_fallback, updated_by_user_id, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(guild_id) DO UPDATE SET
         version = excluded.version,
         preset_id = excluded.preset_id,
         surface_style = excluded.surface_style,
         background_pattern = excluded.background_pattern,
         custom_background_url = excluded.custom_background_url,
         avatar_frame = excluded.avatar_frame,
         profile_effect = excluded.profile_effect,
         reduced_motion_fallback = excluded.reduced_motion_fallback,
         updated_by_user_id = excluded.updated_by_user_id,
         updated_at = excluded.updated_at`,
    )
      .bind(
        guildId,
        nextVersion,
        nextPreset,
        nextSurface,
        nextPattern,
        nextBgUrl,
        nextFrame,
        nextEffect,
        nextReducedMotion ? 1 : 0,
        auth.session.user_id,
        nowIso,
      )
      .run();

    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(),
      guildId,
      interactionId: null,
      source: 'dashboard',
      action: 'appearance.update',
      actorUserId: auth.session.user_id,
      actorLabel,
      outcome: 'ok',
      summary: `Saved Intendant appearance preset "${nextPreset}" (v${nextVersion}).`,
      detail: { version: nextVersion, presetId: nextPreset, avatarFrame: nextFrame, profileEffect: nextEffect },
      createdAt: nowIso,
    });
  }

  const resp = await buildAppearanceResponse({
    requestUrl: request.url,
    env,
    guildId,
    authzGuild: { ...authz.guild, reason: authz.reason as 'owner' | 'administrator' | 'manage_guild' },
    viewerUserId: auth.session.user_id,
    fetcher,
    partialGuild: authz.guild,
  });

  return jsonResponse(resp);
}

export async function handleResetGuildAppearance(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }
  if (!verifySameOrigin(request, env)) {
    return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  }
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }

  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const nowIso = new Date().toISOString();
  const existing = await getStoredAppearance(env.DB, guildId);
  const nextVersion = existing.version + 1;

  await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, nowIso);

  await env.DB.prepare(
    `INSERT INTO guild_appearance_settings (
       guild_id, version, preset_id, surface_style, background_pattern,
       custom_background_url, avatar_frame, profile_effect,
       reduced_motion_fallback, updated_by_user_id, updated_at
     ) VALUES (?, ?, 'neutral_graphite', 'solid', 'none', NULL, 'rounded', 'none', 1, ?, ?)
     ON CONFLICT(guild_id) DO UPDATE SET
       version = excluded.version,
       preset_id = 'neutral_graphite',
       surface_style = 'solid',
       background_pattern = 'none',
       custom_background_url = NULL,
       avatar_frame = 'rounded',
       profile_effect = 'none',
       reduced_motion_fallback = 1,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at`,
  )
    .bind(guildId, nextVersion, auth.session.user_id, nowIso)
    .run();

  const actorLabel = auth.session.global_name ?? auth.session.username;
  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'appearance.reset',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: `Reset Intendant workspace appearance to Neutral Graphite defaults (v${nextVersion}).`,
    detail: { version: nextVersion },
    createdAt: nowIso,
  });

  const resp = await buildAppearanceResponse({
    requestUrl: request.url,
    env,
    guildId,
    authzGuild: { ...authz.guild, reason: authz.reason as 'owner' | 'administrator' | 'manage_guild' },
    viewerUserId: auth.session.user_id,
    fetcher,
    partialGuild: authz.guild,
  });

  return jsonResponse(resp);
}
