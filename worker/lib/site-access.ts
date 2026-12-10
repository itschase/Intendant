import {
  defaultOwnerPublicProfile,
  type SiteAccessApplicantGuildSnapshot,
  type SiteAccessApplicationRecord,
  type SiteAccessApplicationSummary,
  type SiteAccessEventRecord,
  type SiteAccessGrantRecord,
  type SiteAccessNotificationDeliveryRecord,
  type SiteAccessStatusSnapshot,
  type SiteAdminCutoverReadiness,
  type SiteApplicationStatus,
  type SiteOwnerPublicProfile,
  normalizeOwnerLinks,
  ownerDecorationUrl,
  safeOwnerHttps,
} from '../../shared/site-access';
import { constantTimeEqual } from './crypto';
import { errorResponse, isConfiguredValue, isValidSnowflake } from './http';
import type { DiscordPartialGuild, Env } from '../types';
import { resolveAuthenticatedSession, type AuthenticatedContext } from '../routes/auth';

export interface SiteAccessSettingsRow {
  id: string;
  gate_enabled: number;
  reapply_cooldown_hours: number;
  public_primary_origin: string | null;
  public_fallback_origin: string | null;
  owner_profile_json: string;
  cutover_enabled_at: string | null;
  cutover_by_user_id: string | null;
  updated_by_user_id: string | null;
  updated_at: string;
}

export interface SiteAccessApplicationRow {
  id: string;
  user_id: string;
  status: SiteApplicationStatus;
  revision: number;
  username: string;
  global_name: string | null;
  avatar_hash: string | null;
  purpose: string;
  selected_guild_id: string | null;
  selected_guild_name: string | null;
  notes: string | null;
  answers_json: string;
  guild_snapshot_json: string;
  guild_snapshot_partial: number;
  guild_snapshot_at: string | null;
  snapshot_redacted_at: string | null;
  internal_note: string | null;
  public_reason: string | null;
  can_reapply: number;
  cooldown_until: string | null;
  decided_by_user_id: string | null;
  decided_source: 'web' | 'discord' | 'system' | null;
  decided_at: string | null;
  submitted_at: string;
  created_at: string;
  updated_at: string;
}

export interface SiteAccessGrantRow {
  user_id: string;
  status: 'approved' | 'revoked';
  source: 'application' | 'manual_id';
  application_id: string | null;
  username: string | null;
  global_name: string | null;
  avatar_hash: string | null;
  internal_note: string | null;
  public_reason: string | null;
  granted_by_user_id: string;
  granted_at: string;
  revoked_by_user_id: string | null;
  revoked_at: string | null;
  updated_at: string;
}

export interface SiteAccessEventRow {
  id: string;
  application_id: string | null;
  target_user_id: string;
  actor_user_id: string;
  actor_source: 'web' | 'discord' | 'system';
  action: string;
  prior_status: string | null;
  new_status: string;
  internal_note: string | null;
  public_reason: string | null;
  created_at: string;
}

export interface SiteAccessNotificationDeliveryRow {
  id: string;
  application_id: string;
  guild_id: string;
  channel_id: string;
  discord_message_id: string | null;
  discord_message_url: string | null;
  is_synthetic_test: number;
  status: 'queued' | 'sent' | 'ambiguous' | 'failed' | 'blocked_permissions' | 'deleted';
  synced_status: string | null;
  error_message: string | null;
  attempt_count: number;
  last_attempt_at: string | null;
  created_at: string;
  updated_at: string;
}

export function getMasterAdministratorId(env: Env): string | null {
  const raw = env.MASTER_ADMINISTRATOR;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!isConfiguredValue(trimmed) || !isValidSnowflake(trimmed)) return null;
  return trimmed;
}

export function isMasterAdministrator(userId: string | null | undefined, env: Env): boolean {
  if (!userId || !isValidSnowflake(userId)) return false;
  const masterId = getMasterAdministratorId(env);
  if (!masterId) return false;
  return constantTimeEqual(userId, masterId);
}

export function parseOwnerPublicProfile(rawJson: string | null | undefined): SiteOwnerPublicProfile {
  const fallback = defaultOwnerPublicProfile();
  if (!rawJson) return fallback;
  try {
    const parsed = JSON.parse(rawJson) as Partial<SiteOwnerPublicProfile>;
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : fallback.enabled,
      displayName: typeof parsed.displayName === 'string' && parsed.displayName.trim() ? parsed.displayName.trim().slice(0, 64) : fallback.displayName,
      username: typeof parsed.username === 'string' && parsed.username.trim() ? parsed.username.trim().slice(0, 64) : fallback.username,
      avatarUrl: safeOwnerHttps(parsed.avatarUrl),
      bannerUrl: safeOwnerHttps(parsed.bannerUrl),
      avatarDecorationAsset: ownerDecorationUrl(parsed.avatarDecorationAsset) ? parsed.avatarDecorationAsset : null,
      socialLinks: normalizeOwnerLinks(parsed.socialLinks),
      accentColorHex: typeof parsed.accentColorHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accentColorHex.trim()) ? parsed.accentColorHex.trim().toLowerCase() : fallback.accentColorHex,
      bio: typeof parsed.bio === 'string' ? parsed.bio.trim().slice(0, 240) || null : fallback.bio,
      profileUrl: typeof parsed.profileUrl === 'string' && /^https:\/\//.test(parsed.profileUrl.trim()) ? parsed.profileUrl.trim().slice(0, 300) : null,
      roleLabel: typeof parsed.roleLabel === 'string' && parsed.roleLabel.trim() ? parsed.roleLabel.trim().slice(0, 48) : fallback.roleLabel,
      source: parsed.source === 'cached_projection' ? 'cached_projection' : 'manual',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : fallback.updatedAt,
    };
  } catch {
    return fallback;
  }
}

export async function readSiteAccessSettings(db: D1Database): Promise<{
  gateEnabled: boolean;
  reapplyCooldownHours: number;
  publicPrimaryOrigin: string | null;
  publicFallbackOrigin: string | null;
  ownerProfile: SiteOwnerPublicProfile;
  cutoverEnabledAt: string | null;
}> {
  const row = await db
    .prepare(
      `SELECT id, gate_enabled, reapply_cooldown_hours, public_primary_origin, public_fallback_origin,
              owner_profile_json, cutover_enabled_at
       FROM site_access_settings WHERE id = 'default'`,
    )
    .first<SiteAccessSettingsRow>();

  if (!row) {
    return {
      gateEnabled: false,
      reapplyCooldownHours: 24,
      publicPrimaryOrigin: null,
      publicFallbackOrigin: null,
      ownerProfile: defaultOwnerPublicProfile(),
      cutoverEnabledAt: null,
    };
  }

  return {
    gateEnabled: row.gate_enabled === 1,
    reapplyCooldownHours: Number.isFinite(row.reapply_cooldown_hours) ? row.reapply_cooldown_hours : 24,
    publicPrimaryOrigin: row.public_primary_origin,
    publicFallbackOrigin: row.public_fallback_origin,
    ownerProfile: parseOwnerPublicProfile(row.owner_profile_json),
    cutoverEnabledAt: row.cutover_enabled_at,
  };
}

export function applicationSummaryFromRow(row: SiteAccessApplicationRow): SiteAccessApplicationSummary {
  return {
    id: row.id,
    userId: row.user_id,
    status: row.status,
    revision: row.revision,
    purpose: row.purpose,
    selectedGuildId: row.selected_guild_id,
    selectedGuildName: row.selected_guild_name,
    notes: row.notes,
    publicReason: row.public_reason,
    canReapply: row.can_reapply === 1,
    cooldownUntil: row.cooldown_until,
    submittedAt: row.submitted_at,
    decidedAt: row.decided_at,
  };
}

export function applicationRecordFromRow(
  row: SiteAccessApplicationRow,
  delivery: SiteAccessNotificationDeliveryRow | null,
  events: SiteAccessEventRow[],
): SiteAccessApplicationRecord {
  let guildSnapshot: SiteAccessApplicantGuildSnapshot[] = [];
  try {
    const parsed = JSON.parse(row.guild_snapshot_json);
    if (Array.isArray(parsed)) guildSnapshot = parsed as SiteAccessApplicantGuildSnapshot[];
  } catch {
    guildSnapshot = [];
  }
  return {
    id: row.id,
    userId: row.user_id,
    status: row.status,
    revision: row.revision,
    username: row.username,
    globalName: row.global_name,
    avatarHash: row.avatar_hash,
    purpose: row.purpose,
    selectedGuildId: row.selected_guild_id,
    selectedGuildName: row.selected_guild_name,
    notes: row.notes,
    guildSnapshot,
    guildSnapshotPartial: row.guild_snapshot_partial === 1,
    guildSnapshotAt: row.guild_snapshot_at,
    snapshotRedactedAt: row.snapshot_redacted_at,
    internalNote: row.internal_note,
    publicReason: row.public_reason,
    canReapply: row.can_reapply === 1,
    cooldownUntil: row.cooldown_until,
    decidedByUserId: row.decided_by_user_id,
    decidedSource: row.decided_source,
    decidedAt: row.decided_at,
    submittedAt: row.submitted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    delivery: delivery ? deliveryRecordFromRow(delivery) : null,
    events: events.map(eventRecordFromRow),
  };
}

export function deliveryRecordFromRow(row: SiteAccessNotificationDeliveryRow): SiteAccessNotificationDeliveryRecord {
  return {
    id: row.id,
    applicationId: row.application_id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    discordMessageId: row.discord_message_id,
    discordMessageUrl: row.discord_message_url,
    isSyntheticTest: row.is_synthetic_test === 1,
    status: row.status,
    syncedStatus: row.synced_status,
    errorMessage: row.error_message,
    attemptCount: row.attempt_count,
    lastAttemptAt: row.last_attempt_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function eventRecordFromRow(row: SiteAccessEventRow): SiteAccessEventRecord {
  return {
    id: row.id,
    applicationId: row.application_id,
    targetUserId: row.target_user_id,
    actorUserId: row.actor_user_id,
    actorSource: row.actor_source,
    action: row.action,
    priorStatus: row.prior_status,
    newStatus: row.new_status,
    internalNote: row.internal_note,
    publicReason: row.public_reason,
    createdAt: row.created_at,
  };
}

export function grantRecordFromRow(row: SiteAccessGrantRow): SiteAccessGrantRecord {
  return {
    userId: row.user_id,
    status: row.status,
    source: row.source,
    applicationId: row.application_id,
    username: row.username,
    globalName: row.global_name,
    avatarHash: row.avatar_hash,
    internalNote: row.internal_note,
    publicReason: row.public_reason,
    grantedByUserId: row.granted_by_user_id,
    grantedAt: row.granted_at,
    revokedByUserId: row.revoked_by_user_id,
    revokedAt: row.revoked_at,
    updatedAt: row.updated_at,
  };
}

export function summarizeApplicantGuilds(
  guilds: DiscordPartialGuild[],
): { snapshot: SiteAccessApplicantGuildSnapshot[]; partial: boolean } {
  const MAX_SNAPSHOT = 50;
  const partial = guilds.length > MAX_SNAPSHOT;
  const snapshot: SiteAccessApplicantGuildSnapshot[] = guilds.slice(0, MAX_SNAPSHOT).map((g) => {
    let authority: SiteAccessApplicantGuildSnapshot['authority'] = 'member';
    try {
      const bits = BigInt(g.permissions || '0');
      if (g.owner) authority = 'owner';
      else if ((bits & (1n << 3n)) !== 0n) authority = 'administrator';
      else if ((bits & (1n << 5n)) !== 0n) authority = 'manage_guild';
    } catch {
      authority = g.owner ? 'owner' : 'member';
    }
    return {
      id: g.id,
      name: g.name.slice(0, 100),
      iconHash: g.icon ?? null,
      authority,
      permissions: g.permissions,
    };
  });
  return { snapshot, partial };
}

export async function resolveUserSiteAccessSnapshot(
  env: Env,
  userId: string | null | undefined,
  options: { includePendingCount?: boolean; nowMs?: number } = {},
): Promise<SiteAccessStatusSnapshot> {
  const nowMs = options.nowMs ?? Date.now();
  const forceEnforced = env.SITE_ACCESS_ENFORCEMENT === 'enforced';

  if (!userId) {
    try {
      const settings = await readSiteAccessSettings(env.DB);
      return {
        status: 'signed_out',
        allowed: false,
        isMaster: false,
        gateEnabled: forceEnforced || settings.gateEnabled,
        canApply: false,
        application: null,
        publicReason: null,
        cooldownUntil: null,
      };
    } catch {
      return {
        status: 'signed_out',
        allowed: false,
        isMaster: false,
        gateEnabled: true,
        canApply: false,
        application: null,
        publicReason: null,
        cooldownUntil: null,
      };
    }
  }

  const isMaster = isMasterAdministrator(userId, env);

  try {
    const settings = await readSiteAccessSettings(env.DB);
    const gateEnabled = forceEnforced || settings.gateEnabled;

    if (isMaster) {
      let pendingCount: number | undefined;
      if (options.includePendingCount) {
        const countRow = await env.DB
          .prepare(`SELECT COUNT(*) AS n FROM site_access_applications WHERE status = 'pending'`)
          .first<{ n: number }>();
        pendingCount = Number(countRow?.n ?? 0);
      }
      return {
        status: 'approved',
        allowed: true,
        isMaster: true,
        gateEnabled,
        canApply: false,
        application: null,
        publicReason: null,
        cooldownUntil: null,
        ...(pendingCount !== undefined ? { pendingCount } : {}),
      };
    }

    const [grantRow, latestAppRow] = await Promise.all([
      env.DB.prepare(
        `SELECT user_id, status, source, application_id, username, global_name, avatar_hash,
                internal_note, public_reason, granted_by_user_id, granted_at, revoked_by_user_id, revoked_at, updated_at
         FROM site_access_grants WHERE user_id = ?`,
      )
        .bind(userId)
        .first<SiteAccessGrantRow>(),
      env.DB.prepare(
        `SELECT * FROM site_access_applications
         WHERE user_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
      )
        .bind(userId)
        .first<SiteAccessApplicationRow>(),
    ]);

    const appSummary = latestAppRow ? applicationSummaryFromRow(latestAppRow) : null;

    if (grantRow?.status === 'approved') {
      return {
        status: 'approved',
        allowed: true,
        isMaster: false,
        gateEnabled,
        canApply: false,
        application: appSummary,
        publicReason: null,
        cooldownUntil: null,
      };
    }

    if (latestAppRow?.status === 'revoked' || (grantRow?.status === 'revoked' &&
      (!latestAppRow || !grantRow.revoked_at || latestAppRow.created_at <= grantRow.revoked_at))) {
      const currentRevocation = latestAppRow?.status === 'revoked' ? latestAppRow : null;
      const priorPolicy = !currentRevocation && grantRow?.revoked_at ? await env.DB.prepare(`SELECT can_reapply, cooldown_until
        FROM site_access_revoked_reapply WHERE user_id = ? AND revoked_at = ?`).bind(userId, grantRow.revoked_at)
        .first<{ can_reapply: number; cooldown_until: string | null }>() : null;
      const policy = currentRevocation ?? priorPolicy;
      const cooldownUntil = policy?.cooldown_until ?? null;
      return {
        status: 'revoked',
        allowed: false,
        isMaster: false,
        gateEnabled,
        canApply: policy?.can_reapply === 1 && (!cooldownUntil || Date.parse(cooldownUntil) <= nowMs),
        application: currentRevocation ? appSummary : null,
        publicReason: grantRow?.public_reason ?? currentRevocation?.public_reason ?? null,
        cooldownUntil,
      };
    }

    if (latestAppRow?.status === 'pending') {
      return {
        status: 'pending',
        allowed: !gateEnabled && grantRow?.status !== 'revoked',
        isMaster: false,
        gateEnabled,
        canApply: false,
        application: appSummary,
        publicReason: null,
        cooldownUntil: null,
      };
    }

    if (latestAppRow?.status === 'denied') {
      const deniedAt = Date.parse(latestAppRow.decided_at ?? latestAppRow.updated_at);
      const hours = Math.max(0, Math.min(720, settings.reapplyCooldownHours));
      const legacyCooldown = latestAppRow.can_reapply !== 1 && hours > 0 && Number.isFinite(deniedAt) ? new Date(deniedAt + hours * 3600000).toISOString() : null;
      const cooldownUntil = latestAppRow.cooldown_until ?? legacyCooldown;
      return {
        status: 'denied',
        allowed: !gateEnabled && grantRow?.status !== 'revoked',
        isMaster: false,
        gateEnabled,
        canApply: !cooldownUntil || Date.parse(cooldownUntil) <= nowMs,
        application: appSummary,
        publicReason: latestAppRow.public_reason ?? null,
        cooldownUntil,
      };
    }

    return {
      status: 'unapplied',
      allowed: !gateEnabled,
      isMaster: false,
      gateEnabled,
      canApply: true,
      application: null,
      publicReason: null,
      cooldownUntil: null,
    };
  } catch {
    // Fail closed when the access store is unavailable.
    return {
      status: 'unavailable',
      allowed: false,
      isMaster,
      gateEnabled: true,
      canApply: false,
      application: null,
      publicReason: 'Access control verification is temporarily unavailable.',
      cooldownUntil: null,
    };
  }
}

export async function authorizeProtectedSiteRequest(
  request: Request,
  env: Env,
): Promise<
  | { ok: true; access: SiteAccessStatusSnapshot; auth: AuthenticatedContext | null }
  | { ok: false; response: Response }
> {
  // Pre-auth fast check for cutover status if unauthenticated so pre-cutover staged behavior stays explicit
  let auth: AuthenticatedContext | null;
  try {
    auth = await resolveAuthenticatedSession(request, env);
  } catch {
    return {
      ok: false,
      response: errorResponse(503, 'Authentication store unavailable.', 'SITE_ACCESS_UNAVAILABLE'),
    };
  }

  if (!auth) {
    return {
      ok: false,
      response: errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED'),
    };
  }

  const access = await resolveUserSiteAccessSnapshot(env, auth.session.user_id);
  if (access.status === 'unavailable') {
    return {
      ok: false,
      response: errorResponse(
        503,
        'Site access verification is temporarily unavailable. Protected access is withheld.',
        'SITE_ACCESS_UNAVAILABLE',
      ),
    };
  }

  if (!access.allowed) {
    return {
      ok: false,
      response: errorResponse(
        403,
        access.status === 'revoked'
          ? 'Your Intendant access was revoked.'
          : access.status === 'denied'
            ? 'Your Intendant access application was denied.'
            : 'Site access approval is required before opening the dashboard.',
        'SITE_ACCESS_REQUIRED',
      ),
    };
  }

  return { ok: true, access, auth };
}

export async function authorizeMasterAdminRequest(
  request: Request,
  env: Env,
): Promise<{ ok: true; auth: AuthenticatedContext } | { ok: false; response: Response }> {
  let auth: AuthenticatedContext | null;
  try {
    auth = await resolveAuthenticatedSession(request, env);
  } catch {
    return {
      ok: false,
      response: errorResponse(503, 'Authentication store unavailable.', 'SITE_ACCESS_UNAVAILABLE'),
    };
  }
  if (!auth) {
    return {
      ok: false,
      response: errorResponse(401, 'Sign in as the service administrator.', 'UNAUTHENTICATED'),
    };
  }
  if (!isMasterAdministrator(auth.session.user_id, env)) {
    return {
      ok: false,
      response: errorResponse(403, 'Site administration is restricted to the service administrator.', 'MASTER_ADMIN_REQUIRED'),
    };
  }
  return { ok: true, auth };
}

export async function getCutoverReadiness(env: Env): Promise<SiteAdminCutoverReadiness> {
  const settings = await readSiteAccessSettings(env.DB);
  const staticPrimaryOrigin = settings.publicPrimaryOrigin ?? (isConfiguredValue(env.SITE_PRIMARY_ORIGIN) ? env.SITE_PRIMARY_ORIGIN! : null);
  const staticFallbackOrigin = settings.publicFallbackOrigin ?? (isConfiguredValue(env.SITE_FALLBACK_ORIGIN) ? env.SITE_FALLBACK_ORIGIN! : null);
  const [notifRow, approvedRow, pendingRow, liveReleaseRow, schema] = await Promise.all([
    env.DB.prepare(
      `SELECT guild_id, channel_id, privacy_verified, privacy_acknowledged
       FROM site_access_notification_config WHERE id = 'default'`,
    ).first<{
      guild_id: string | null;
      channel_id: string | null;
      privacy_verified: number;
      privacy_acknowledged: number;
    }>(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM site_access_grants WHERE status = 'approved'`).first<{ n: number }>(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM site_access_applications WHERE status = 'pending'`).first<{ n: number }>(),
      env.DB.prepare(`SELECT r.revision_tag, r.target_receipts_json FROM site_releases r JOIN site_documents d ON d.live_release_id = r.id WHERE d.id = 'default' AND r.status = 'live'`).first<{ revision_tag: string; target_receipts_json: string }>(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('site_release_verification') AND type = 'table'`).first<{ n: number }>(),
  ]);

  let liveReleaseTag: string | null = null;
  if (liveReleaseRow && staticPrimaryOrigin && staticFallbackOrigin && staticPrimaryOrigin !== staticFallbackOrigin) {
    try {
      const receipts = JSON.parse(liveReleaseRow.target_receipts_json) as Array<{ url?: string; status?: string; verifiedAt?: string }>;
      if (Array.isArray(receipts) && [staticPrimaryOrigin, staticFallbackOrigin].every(origin =>
        receipts.some(receipt => receipt?.url === origin && receipt.status === 'live' && receipt.verifiedAt))) {
        liveReleaseTag = liveReleaseRow.revision_tag;
      }
    } catch { /* No verified release for the current origins. */ }
  }

  return {
    gateEnabled: env.SITE_ACCESS_ENFORCEMENT === 'enforced' || settings.gateEnabled,
    masterConfigured: getMasterAdministratorId(env) !== null,
    migrationReady: schema?.n === 1,
    notificationConfigured: Boolean(notifRow?.guild_id && notifRow?.channel_id),
    notificationPrivacyReady: Boolean(notifRow?.privacy_verified === 1 || notifRow?.privacy_acknowledged === 1),
    captchaConfigured: isConfiguredValue(env.TURNSTILE_SECRET_KEY) && isConfiguredValue(env.TURNSTILE_SITE_KEY),
    turnstileSiteKeyConfigured: isConfiguredValue(env.TURNSTILE_SITE_KEY),
    approvedUserCount: Number(approvedRow?.n ?? 0),
    pendingCount: Number(pendingRow?.n ?? 0),
    staticPrimaryOrigin,
    staticFallbackOrigin,
    liveReleaseTag,
    cutoverEnabledAt: settings.cutoverEnabledAt,
  };
}
