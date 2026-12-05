import type {
  AppearanceAvatarFrame,
  AppearanceBackgroundPattern,
  AppearancePresetId,
  AppearanceProfileEffect,
  AppearanceSurfaceStyle,
  GuildAppearanceResponse,
  GuildAppearanceSettings,
} from '../../shared/types';
import { getAuthorizedGuildRecord, insertAuditEventIdempotent } from '../lib/db';
import {
  buildGuildBannerCdnUrl,
  buildGuildIconCdnUrl,
  buildGuildSplashCdnUrl,
  fetchDiscordGuildLiveContext,
  inspectBotInstallation,
  patchBotMemberNickname,
  type FetchLike,
} from '../lib/discord-api';
import {
  errorResponse,
  isValidSnowflake,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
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
  // Block XSS schemes and non-HTTPS assets strictly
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

async function buildAppearanceResponse(params: {
  env: Env;
  guildId: string;
  authzGuild: { name: string; icon: string | null; banner?: string | null; splash?: string | null; reason: 'owner' | 'administrator' | 'manage_guild' };
  viewerUserId: string;
  fetcher: FetchLike;
  partialGuild: import('../types').DiscordPartialGuild;
}): Promise<GuildAppearanceResponse> {
  const { env, guildId, viewerUserId, fetcher, partialGuild } = params;
  const [storedGuild, settings, context, botInspection] = await Promise.all([
    getAuthorizedGuildRecord(env.DB, guildId),
    getStoredAppearance(env.DB, guildId),
    fetchDiscordGuildLiveContext(env, guildId, viewerUserId, partialGuild, fetcher),
    inspectBotInstallation(env, guildId, fetcher),
  ]);

  const iconHash = context.guild?.icon ?? storedGuild?.icon_hash ?? partialGuild.icon;
  const bannerHash = context.guild?.banner ?? storedGuild?.banner_hash ?? partialGuild.banner ?? null;
  const splashHash = context.guild?.splash ?? storedGuild?.splash_hash ?? partialGuild.splash ?? null;

  const canEditBotNickname =
    botInspection.installationStatus === 'installed' && botInspection.hasAdministratorGrant === true;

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
      current: context.botMember?.nick ?? null,
      editable: canEditBotNickname,
      reason: canEditBotNickname
        ? 'Verified Administrator lets authorized managers preview and update Intendant’s server nickname via Discord PATCH /guilds/{id}/members/@me.'
        : 'Bot must be installed with verified Administrator before updating Intendant’s Discord server nickname.',
    },
    discordFieldNotice:
      'Intendant workspace presets, avatar frames, and background effects style only the Intendant dashboard. They never alter Discord user profiles, member avatars, or Discord server icons/banners.',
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
    env,
    guildId,
    authzGuild: { ...authz.guild, reason: authz.reason as 'owner' | 'administrator' | 'manage_guild' },
    viewerUserId: auth.session.user_id,
    fetcher,
    partialGuild: authz.guild,
  });

  return jsonResponse(resp);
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

  // Handle audited Discord bot nickname update when explicitly requested
  if (Object.prototype.hasOwnProperty.call(body, 'botNickname')) {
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

  // Ensure guild record exists before foreign key write
  await env.DB.prepare(
    `INSERT INTO guilds (id, name, icon_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`,
  )
    .bind(guildId, authz.guild.name, authz.guild.icon, nowIso, nowIso)
    .run();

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

  const resp = await buildAppearanceResponse({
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

  await env.DB.prepare(
    `INSERT INTO guilds (id, name, icon_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`,
  )
    .bind(guildId, authz.guild.name, authz.guild.icon, nowIso, nowIso)
    .run();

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
    env,
    guildId,
    authzGuild: { ...authz.guild, reason: authz.reason as 'owner' | 'administrator' | 'manage_guild' },
    viewerUserId: auth.session.user_id,
    fetcher,
    partialGuild: authz.guild,
  });

  return jsonResponse(resp);
}
