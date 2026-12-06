import {
  defaultModerationSettings,
  moderationActionLabel,
  type ModerationAction,
  type ModerationCaseRecord,
  type ModerationDmStatus,
  type ModerationSettings,
} from '../../shared/moderation';
import type { DiscordGuild, DiscordMember, DiscordRole } from '../types';
import { compareRolesHighestFirst, FULL_DISCORD_PERMISSIONS, isRoleStrictlyLowerThan, parseRawBits } from './roles';

interface RawModerationSettingsRow {
  guild_id: string;
  log_channel_id: string | null;
  log_channel_name: string | null;
  dm_on_warn: number;
  dm_on_timeout: number;
  dm_on_kick: number;
  dm_on_ban: number;
  warn_auto_timeout_threshold: number;
  warn_auto_timeout_minutes: number;
  updated_at: string;
}

interface RawModerationCaseRow {
  id: string;
  guild_id: string;
  case_number: number;
  action: ModerationAction;
  target_user_id: string;
  target_username: string;
  actor_user_id: string;
  actor_label: string;
  reason: string;
  duration_minutes: number | null;
  expires_at: string | null;
  active: number;
  dm_status: ModerationDmStatus;
  log_message_id: string | null;
  parent_case_id: string | null;
  revoked_at: string | null;
  revoked_by_user_id: string | null;
  revoked_by_label: string | null;
  revoke_reason: string | null;
  created_at: string;
}

export function mapModerationSettingsRow(row: RawModerationSettingsRow | null | undefined): ModerationSettings {
  if (!row) return { ...defaultModerationSettings };
  return {
    logChannelId: row.log_channel_id,
    logChannelName: row.log_channel_name,
    dmOnWarn: row.dm_on_warn === 1,
    dmOnTimeout: row.dm_on_timeout === 1,
    dmOnKick: row.dm_on_kick === 1,
    dmOnBan: row.dm_on_ban === 1,
    warnAutoTimeoutThreshold: row.warn_auto_timeout_threshold,
    warnAutoTimeoutMinutes: row.warn_auto_timeout_minutes,
    updatedAt: row.updated_at,
  };
}

export function mapModerationCaseRow(row: RawModerationCaseRow): ModerationCaseRecord {
  return {
    id: row.id,
    guildId: row.guild_id,
    caseNumber: row.case_number,
    action: row.action,
    targetUserId: row.target_user_id,
    targetUsername: row.target_username,
    actorUserId: row.actor_user_id,
    actorLabel: row.actor_label,
    reason: row.reason,
    durationMinutes: row.duration_minutes,
    expiresAt: row.expires_at,
    active: row.active === 1,
    dmStatus: row.dm_status,
    logMessageId: row.log_message_id,
    parentCaseId: row.parent_case_id,
    revokedAt: row.revoked_at,
    revokedByUserId: row.revoked_by_user_id,
    revokedByLabel: row.revoked_by_label,
    revokeReason: row.revoke_reason,
    createdAt: row.created_at,
  };
}

export async function getModerationSettings(
  db: D1Database,
  guildId: string,
): Promise<ModerationSettings> {
  const row = await db
    .prepare('SELECT * FROM moderation_settings WHERE guild_id = ?')
    .bind(guildId)
    .first<RawModerationSettingsRow>();
  return mapModerationSettingsRow(row);
}

export async function listModerationCases(
  db: D1Database,
  guildId: string,
  options: { action?: ModerationAction | null; targetUserId?: string | null; query?: string | null; limit?: number } = {},
): Promise<ModerationCaseRecord[]> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  const likePattern = options.query?.trim()
    ? `%${options.query.trim().toLowerCase().replace(/[%_]/g, '')}%`
    : null;

  const result = await db
    .prepare(
      `SELECT * FROM moderation_cases
       WHERE guild_id = ?
         AND (? IS NULL OR action = ?)
         AND (? IS NULL OR target_user_id = ?)
         AND (? IS NULL OR (
           lower(target_username) LIKE ?
           OR target_user_id LIKE ?
           OR lower(reason) LIKE ?
           OR CAST(case_number AS TEXT) = ?
         ))
       ORDER BY case_number DESC
       LIMIT ?`,
    )
    .bind(
      guildId,
      options.action ?? null,
      options.action ?? null,
      options.targetUserId ?? null,
      options.targetUserId ?? null,
      likePattern,
      likePattern,
      likePattern,
      likePattern,
      options.query?.trim().replace(/^#/, '') ?? '',
      limit,
    )
    .all<RawModerationCaseRow>();

  return result.results.map(mapModerationCaseRow);
}

export async function listActiveWarningCounts(
  db: D1Database,
  guildId: string,
): Promise<Record<string, number>> {
  const rows = await db
    .prepare(
      `SELECT target_user_id, COUNT(*) AS active_count
       FROM moderation_cases
       WHERE guild_id = ? AND action = 'warn' AND active = 1
       GROUP BY target_user_id`,
    )
    .bind(guildId)
    .all<{ target_user_id: string; active_count: number }>();

  const counts: Record<string, number> = {};
  for (const row of rows.results) {
    counts[row.target_user_id] = row.active_count;
  }
  return counts;
}

export async function countActiveWarningsForUser(
  db: D1Database,
  guildId: string,
  targetUserId: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS active_count
       FROM moderation_cases
       WHERE guild_id = ? AND target_user_id = ? AND action = 'warn' AND active = 1`,
    )
    .bind(guildId, targetUserId)
    .first<{ active_count: number }>();
  return row?.active_count ?? 0;
}

export async function insertModerationCase(
  db: D1Database,
  params: {
    guildId: string;
    action: ModerationAction;
    targetUserId: string;
    targetUsername: string;
    actorUserId: string;
    actorLabel: string;
    reason: string;
    durationMinutes?: number | null;
    expiresAt?: string | null;
    active?: boolean;
    dmStatus: ModerationDmStatus;
    logMessageId?: string | null;
    parentCaseId?: string | null;
    createdAt: string;
  },
): Promise<ModerationCaseRecord> {
  const id = `mcase_${crypto.randomUUID()}`;
  const activeFlag = params.active === false ? 0 : 1;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const nextRow = await db
      .prepare('SELECT COALESCE(MAX(case_number), 0) + 1 AS next_num FROM moderation_cases WHERE guild_id = ?')
      .bind(params.guildId)
      .first<{ next_num: number }>();
    const caseNumber = nextRow?.next_num ?? 1;

    try {
      await db
        .prepare(
          `INSERT INTO moderation_cases (
             id, guild_id, case_number, action, target_user_id, target_username,
             actor_user_id, actor_label, reason, duration_minutes, expires_at,
             active, dm_status, log_message_id, parent_case_id, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          params.guildId,
          caseNumber,
          params.action,
          params.targetUserId,
          params.targetUsername,
          params.actorUserId,
          params.actorLabel,
          params.reason,
          params.durationMinutes ?? null,
          params.expiresAt ?? null,
          activeFlag,
          params.dmStatus,
          params.logMessageId ?? null,
          params.parentCaseId ?? null,
          params.createdAt,
        )
        .run();

      const inserted = await db
        .prepare('SELECT * FROM moderation_cases WHERE id = ?')
        .bind(id)
        .first<RawModerationCaseRow>();
      if (inserted) return mapModerationCaseRow(inserted);
      break;
    } catch (err) {
      if (attempt === 2) throw err;
    }
  }

  throw new Error('Could not allocate moderation case number.');
}

function highestMemberRole(guild: DiscordGuild, member: DiscordMember | null): DiscordRole | null {
  if (!member) return null;
  const roleMap = new Map(guild.roles.map((r) => [r.id, r]));
  const assigned = member.roles
    .map((id) => roleMap.get(id))
    .filter((r): r is DiscordRole => Boolean(r))
    .sort(compareRolesHighestFirst);
  if (assigned.length > 0) return assigned[0];
  return roleMap.get(guild.id) ?? null;
}

function memberEffectiveBits(guild: DiscordGuild, member: DiscordMember | null): bigint {
  if (!member) return 0n;
  const roleMap = new Map(guild.roles.map((r) => [r.id, r]));
  let bits = 0n;
  const everyone = roleMap.get(guild.id);
  if (everyone) bits |= parseRawBits(everyone.permissions);
  for (const rId of member.roles) {
    const r = roleMap.get(rId);
    if (r) bits |= parseRawBits(r.permissions);
  }
  if (member.permissions) bits |= parseRawBits(member.permissions);
  return bits;
}

export function evaluateModerationSafety(params: {
  action: ModerationAction;
  guild: DiscordGuild;
  botMember: DiscordMember | null;
  actorMember: DiscordMember | null;
  actorUserId: string;
  actorIsOwner: boolean;
  actorOAuthPermissionsRaw: string;
  targetUserId: string;
  targetMember: DiscordMember | null;
}): { ok: true } | { ok: false; status: number; code: string; error: string } {
  const { action, guild, botMember, actorMember, actorUserId, actorIsOwner, actorOAuthPermissionsRaw, targetUserId, targetMember } = params;

  if (targetUserId === actorUserId) {
    return { ok: false, status: 400, code: 'SELF_MODERATION_BLOCKED', error: 'You cannot run moderation actions on your own account.' };
  }
  if (targetUserId === guild.owner_id) {
    return { ok: false, status: 403, code: 'OWNER_TARGET_BLOCKED', error: 'The Discord server owner cannot be moderated.' };
  }
  if (botMember?.user?.id && targetUserId === botMember.user.id) {
    return { ok: false, status: 400, code: 'BOT_TARGET_BLOCKED', error: 'Intendant cannot moderate its own bot account.' };
  }

  const botBits = memberEffectiveBits(guild, botMember);
  if ((botBits & FULL_DISCORD_PERMISSIONS.ADMINISTRATOR) === 0n) {
    return {
      ok: false,
      status: 409,
      code: 'BOT_ADMINISTRATOR_REQUIRED',
      error: 'Intendant requires Administrator permission on this server before running moderation actions.',
    };
  }

  // Check actor Discord authority for the requested action
  const actorBits = parseRawBits(actorOAuthPermissionsRaw) | memberEffectiveBits(guild, actorMember);
  const isOwner = actorIsOwner || guild.owner_id === actorUserId;
  if (!isOwner && (actorBits & FULL_DISCORD_PERMISSIONS.ADMINISTRATOR) === 0n) {
    const requiredPerm =
      action === 'ban' || action === 'unban'
        ? { bit: FULL_DISCORD_PERMISSIONS.BAN_MEMBERS, label: 'Ban Members' }
        : action === 'kick'
          ? { bit: FULL_DISCORD_PERMISSIONS.KICK_MEMBERS, label: 'Kick Members' }
          : { bit: FULL_DISCORD_PERMISSIONS.MODERATE_MEMBERS, label: 'Timeout Members' };
    if ((actorBits & requiredPerm.bit) === 0n) {
      return {
        ok: false,
        status: 403,
        code: 'ACTOR_PERMISSION_MISSING',
        error: `Your Discord account needs Administrator or ${requiredPerm.label} to issue a ${moderationActionLabel(action).toLowerCase()}.`,
      };
    }
  }

  // Check role hierarchy when target is currently in the guild
  if (targetMember) {
    const targetTop = highestMemberRole(guild, targetMember);
    const botTop = highestMemberRole(guild, botMember);
    if (targetTop && botTop && targetTop.id !== guild.id && !isRoleStrictlyLowerThan(targetTop, botTop)) {
      return {
        ok: false,
        status: 409,
        code: 'MODERATION_HIERARCHY_BLOCKED',
        error: `${targetMember.user?.username ?? 'This member'} holds a role at or above Intendant's highest role.`,
      };
    }
    if (!isOwner) {
      const actorTop = highestMemberRole(guild, actorMember);
      if (targetTop && (!actorTop || (targetTop.id !== guild.id && !isRoleStrictlyLowerThan(targetTop, actorTop)))) {
        return {
          ok: false,
          status: 403,
          code: 'ACTOR_HIERARCHY_BLOCKED',
          error: 'You can only moderate members whose highest role sits below your highest role.',
        };
      }
    }
  }

  return { ok: true };
}
