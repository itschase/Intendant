import { communityInboxRetentionMs } from '../../shared/community-ingest-auth';
import { communityEventKey, isCommunityEvent, type CommunityEvent } from '../../shared/community-events';
import { getPersistentRole } from './persistent-role-enrollments';
import { previewCommunityRoleAction, type CommunityRoleAction } from './community-role-actions';

export const autoRoleReadyWindowMs = 15 * 60_000;

export type JoinRoleSource = 'auto' | 'persistent';
export interface AutoRoleSettings { role_id: string; enabled: number; enabled_since: number; revision: number; updated_by: string }
export interface AutoRoleDiscord {
  /** Fetch fresh guild, all channels, bot and exact member; null means unavailable. */
  load(guildId: string, memberId: string): Promise<Pick<CommunityRoleAction, 'guild' | 'channels' | 'bot' | 'member'> | null>;
  add(guildId: string, memberId: string, roleId: string, source?: JoinRoleSource | 'reaction'): Promise<'accepted' | 'rejected' | 'uncertain' | 'throttled'>;
  /** True only once a shared backoff is durably in place. */
  backedOff?(): Promise<boolean>;
}

/** Call only after owner authorization, origin and CSRF checks. Disabling never removes roles. */
export async function setAutoRole(db: D1Database, guildId: string, roleId: string, enabled: boolean, actorId: string, now: number) {
  if (![guildId, roleId, actorId].every((id) => /^\d{17,20}$/.test(id)) || !Number.isSafeInteger(now)) throw new RangeError('Invalid auto role settings.');
  await db.prepare(`INSERT INTO community_auto_role_settings (guild_id, role_id, enabled, enabled_since, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(guild_id, role_id) DO UPDATE SET
    enabled=excluded.enabled, enabled_since=CASE WHEN community_auto_role_settings.enabled = excluded.enabled AND community_auto_role_settings.updated_by = excluded.updated_by THEN community_auto_role_settings.enabled_since ELSE excluded.enabled_since END, updated_by=excluded.updated_by,
    updated_at=excluded.updated_at, revision=community_auto_role_settings.revision+1`)
    .bind(guildId, roleId, Number(enabled), now, actorId, now).run();
}

export async function getAutoRole(db: D1Database, guildId: string, roleId?: string) {
  return db.prepare(`SELECT role_id, enabled, enabled_since, revision, updated_by FROM community_auto_role_settings
    WHERE guild_id = ?1 AND (?2 IS NULL OR role_id = ?2) ORDER BY role_id LIMIT 1`)
    .bind(guildId, roleId ?? null).first<AutoRoleSettings>();
}
export async function listAutoRoles(db: D1Database, guildId: string) {
  return (await db.prepare('SELECT role_id, enabled, enabled_since, revision, updated_by FROM community_auto_role_settings WHERE guild_id = ? ORDER BY role_id')
    .bind(guildId).all<AutoRoleSettings>()).results;
}

/** Preview never writes; the configured role is evaluated against fresh Discord data. */
export async function previewAutoRole(db: D1Database, discord: AutoRoleDiscord, guildId: string, memberId: string, roleId?: string) {
  const settings = await getAutoRole(db, guildId, roleId);
  if (!settings || !settings.enabled) return { ok: false as const, reason: 'disabled', explanation: 'Auto Roles is disabled.' };
  const context = await discord.load(guildId, memberId);
  if (!context || context.guild.id !== guildId || context.member?.user?.id !== memberId) {
    return { ok: false as const, reason: 'unverified_state', explanation: 'Current server or member data is unavailable.' };
  }
  return { ...previewCommunityRoleAction({ ...context, roleId: settings.role_id, protectedRoleIds: new Set(),
    source: { kind: 'auto', enabled: true, verifiedJoin: true, configuredRoleIds: new Set([settings.role_id]) } }),
    manualRoleProtection: 'Existing assignments are never removed by Auto Roles.' };
}

/** Only verified, newly observed, completed human joins may enter. Unknown membership screening is skipped. */
export async function processAutoRoleJoin(db: D1Database, discord: AutoRoleDiscord, event: CommunityEvent, now: number, requireIntake = false, screeningReadyAt?: number, roleId?: string, source: JoinRoleSource = 'auto') {
  const readyAt = requireIntake ? screeningReadyAt ?? event.observedAt : event.observedAt;
  if (!isCommunityEvent(event) || event.kind !== 'member_join' || !event.member || event.member.bot ||
      event.member.pending !== false || !event.member.joinedAt || readyAt > now || readyAt < event.observedAt ||
      now - readyAt > autoRoleReadyWindowMs || now - event.observedAt > communityInboxRetentionMs) return { status: 'skipped' as const };
  const guildId = event.guildId;
  const memberId = event.subjectId;
  const joinedAt = Date.parse(event.member.joinedAt);
  const at = event.observedAt;
  const resolve = async (id?: string) => {
    if (source === 'auto') {
      const rule = await getAutoRole(db, guildId, id);
      return rule?.enabled && rule.enabled_since <= at ? rule : null;
    }
    if (!id || !requireIntake) return null;
    const rule = await getPersistentRole(db, guildId, memberId, id);
    return rule && rule.enabled_since <= at && rule.expires_at > now && rule.verified_join_at < joinedAt ? rule : null;
  };
  const config = await resolve(roleId);
  if (!config || (requireIntake && !await intakeActive(db, guildId))) return { status: 'skipped' as const };
  const key = communityEventKey(event);
  const configQuery = source === 'auto'
    ? 'SELECT guild_id, role_id, revision FROM community_auto_role_settings WHERE guild_id=? AND role_id=? AND revision=? AND enabled=1 AND enabled_since<=?'
    : 'SELECT guild_id, role_id, revision FROM persistent_role_enrollments WHERE guild_id=? AND role_id=? AND revision=? AND enabled_since<=? AND member_id=? AND expires_at>? AND verified_join_at<?';
  const configBinds = [guildId, config.role_id, config.revision, at,
    ...(source === 'persistent' ? [memberId, now, joinedAt] : [])];
  const claim = await db.prepare(`INSERT INTO community_auto_role_receipts
    (guild_id, event_key, member_id, role_id, config_revision, status, created_at, updated_at, source)
    SELECT guild_id, ?, ?, role_id, revision, 'claimed', ?, ?, ? FROM (${configQuery}) WHERE 1
    ON CONFLICT(guild_id, event_key, role_id) DO NOTHING`)
    .bind(key, memberId, now, now, source, ...configBinds).run();
  if (claim.meta.changes !== 1) return { status: 'duplicate_or_changed' as const };
  let outcome: 'accepted' | 'rejected' | 'uncertain' | 'skipped' | 'throttled' = 'skipped';
  try {
    if (await discord.backedOff?.()) return { status: outcome = 'throttled' };
    const context = await discord.load(event.guildId, event.subjectId);
    if (await discord.backedOff?.()) return { status: outcome = 'throttled' };
    const latest = await resolve(config.role_id);
    if (!context || context.guild.id !== event.guildId || context.member?.user?.id !== event.subjectId ||
        context.member.pending === true || context.member.user.bot === true || !latest || latest.revision !== config.revision ||
        (requireIntake && (context.guild.owner_id !== config.updated_by || context.member.pending !== false ||
          Date.parse(context.member.joined_at ?? '') !== joinedAt))) return { status: outcome };
    const decision = previewCommunityRoleAction({ ...context, roleId: config.role_id, protectedRoleIds: new Set(),
      source: { kind: 'auto', enabled: true, verifiedJoin: true, configuredRoleIds: new Set([config.role_id]) } });
    if (!decision.ok || !decision.changeRequired) return { status: outcome, preview: decision };
    if (requireIntake && !(await db.prepare(
      `SELECT 1 FROM (${configQuery}) c JOIN community_event_intake i ON i.guild_id=c.guild_id AND i.enabled=1
       WHERE NOT EXISTS (SELECT 1 FROM community_event_inbox e WHERE e.guild_id=c.guild_id AND e.subject_id=?
       AND e.kind IN ('member_leave','ban_add') AND e.observed_at >= ?)`,
    ).bind(...configBinds, memberId, at).first())) return { status: outcome };
    if (await discord.backedOff?.()) return { status: outcome = 'throttled' };
    // A claimed receipt is intentionally never replayed after a crash. A write may have succeeded.
    outcome = 'uncertain';
    outcome = source === 'auto' ? await discord.add(guildId, memberId, config.role_id) : await discord.add(guildId, memberId, config.role_id, source);
    return { status: outcome, preview: decision };
  } finally {
    if (outcome === 'throttled') {
      // We know no Discord write happened (or Discord definitively answered 429).
      // Do not finalize this claim: the next eligible tick must re-check the whole join.
      await db.prepare("DELETE FROM community_auto_role_receipts WHERE guild_id=? AND event_key=? AND role_id=? AND status='claimed'")
        .bind(event.guildId, key, config.role_id).run();
    } else {
      await db.prepare('UPDATE community_auto_role_receipts SET status = ?, updated_at = ? WHERE guild_id = ? AND event_key = ? AND role_id = ? AND status = ?')
        .bind(outcome, now, event.guildId, key, config.role_id, 'claimed').run();
    }
  }
}

async function intakeActive(db: D1Database, guildId: string) {
  return Boolean(await db.prepare('SELECT 1 FROM community_event_intake WHERE guild_id = ? AND enabled = 1').bind(guildId).first());
}
