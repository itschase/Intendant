import type {
  DeliveryStatus,
  GuildIssue,
  IssueSeverity,
  ManagerNotificationItem,
  NotificationCadence,
  NotificationDeliveryRecord,
  NotificationPreferences,
} from '../../shared/types';
import { isValidSnowflake } from './http';
import type { IssueTransition } from './issues';

interface RawPrefRow {
  user_id: string;
  guild_id: string;
  enabled_severities_json: string;
  muted_rules_json: string;
  cadence: NotificationCadence;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  timezone: string;
  staff_channel_id: string | null;
  staff_channel_name: string | null;
  staff_channel_enabled: number;
  urgent_alerts_enabled: number;
  allow_role_mentions_json: string;
  dm_opt_in: number;
  updated_at: string;
}

interface RawInboxRow {
  id: string;
  user_id: string;
  guild_id: string;
  issue_id: string | null;
  audit_event_id: string | null;
  category: ManagerNotificationItem['category'];
  severity: IssueSeverity;
  title: string;
  summary: string;
  read_at: string | null;
  created_at: string;
}

interface RawDeliveryRow {
  id: string;
  guild_id: string;
  initiated_by_user_id: string;
  destination_type: 'staff_channel' | 'discord_dm';
  destination_id: string;
  destination_label: string;
  category: 'test' | 'digest' | 'urgent_alert';
  transition_dedupe_key: string | null;
  payload_summary: string;
  allowed_role_ids_json: string;
  status: DeliveryStatus;
  provider_message_id: string | null;
  error_message: string | null;
  attempt_count: number;
  created_at: string;
  updated_at: string;
}

const DEFAULT_SEVERITIES: IssueSeverity[] = ['error', 'warning'];

function safeParseArray<T extends string>(raw: string | null | undefined, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function defaultNotificationPreferences(guildId: string, nowIso = new Date().toISOString()): NotificationPreferences {
  return {
    guildId,
    enabledSeverities: [...DEFAULT_SEVERITIES],
    mutedRules: [],
    cadence: 'realtime',
    quietHoursStart: null,
    quietHoursEnd: null,
    timezone: 'UTC',
    staffChannelId: null,
    staffChannelName: null,
    staffChannelEnabled: false,
    urgentAlertsEnabled: true,
    allowRoleMentions: [],
    dmOptIn: false,
    updatedAt: nowIso,
  };
}

export async function getNotificationPreferences(
  db: D1Database,
  userId: string,
  guildId: string,
): Promise<NotificationPreferences> {
  const row = await db
    .prepare(
      `SELECT user_id, guild_id, enabled_severities_json, muted_rules_json, cadence,
              quiet_hours_start, quiet_hours_end, timezone, staff_channel_id,
              staff_channel_name, staff_channel_enabled, urgent_alerts_enabled,
              allow_role_mentions_json, dm_opt_in, updated_at
       FROM notification_preferences
       WHERE user_id = ? AND guild_id = ?`,
    )
    .bind(userId, guildId)
    .first<RawPrefRow>();

  if (!row) {
    return defaultNotificationPreferences(guildId);
  }

  return {
    guildId: row.guild_id,
    enabledSeverities: safeParseArray<IssueSeverity>(row.enabled_severities_json, DEFAULT_SEVERITIES),
    mutedRules: safeParseArray<string>(row.muted_rules_json, []),
    cadence: row.cadence,
    quietHoursStart: row.quiet_hours_start,
    quietHoursEnd: row.quiet_hours_end,
    timezone: row.timezone || 'UTC',
    staffChannelId: row.staff_channel_id,
    staffChannelName: row.staff_channel_name,
    staffChannelEnabled: row.staff_channel_enabled === 1,
    urgentAlertsEnabled: row.urgent_alerts_enabled === 1,
    allowRoleMentions: safeParseArray<string>(row.allow_role_mentions_json, []).filter(isValidSnowflake),
    dmOptIn: row.dm_opt_in === 1,
    updatedAt: row.updated_at,
  };
}

export async function saveNotificationPreferences(
  db: D1Database,
  userId: string,
  guildId: string,
  prefs: NotificationPreferences,
): Promise<NotificationPreferences> {
  await db
    .prepare(
      `INSERT INTO notification_preferences (
         user_id, guild_id, enabled_severities_json, muted_rules_json, cadence,
         quiet_hours_start, quiet_hours_end, timezone, staff_channel_id,
         staff_channel_name, staff_channel_enabled, urgent_alerts_enabled,
         allow_role_mentions_json, dm_opt_in, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, guild_id) DO UPDATE SET
         enabled_severities_json = excluded.enabled_severities_json,
         muted_rules_json = excluded.muted_rules_json,
         cadence = excluded.cadence,
         quiet_hours_start = excluded.quiet_hours_start,
         quiet_hours_end = excluded.quiet_hours_end,
         timezone = excluded.timezone,
         staff_channel_id = excluded.staff_channel_id,
         staff_channel_name = excluded.staff_channel_name,
         staff_channel_enabled = excluded.staff_channel_enabled,
         urgent_alerts_enabled = excluded.urgent_alerts_enabled,
         allow_role_mentions_json = excluded.allow_role_mentions_json,
         dm_opt_in = excluded.dm_opt_in,
         updated_at = excluded.updated_at`,
    )
    .bind(
      userId,
      guildId,
      JSON.stringify(prefs.enabledSeverities),
      JSON.stringify(prefs.mutedRules),
      prefs.cadence,
      prefs.quietHoursStart,
      prefs.quietHoursEnd,
      prefs.timezone,
      prefs.staffChannelId,
      prefs.staffChannelName,
      prefs.staffChannelEnabled ? 1 : 0,
      prefs.urgentAlertsEnabled ? 1 : 0,
      JSON.stringify(prefs.allowRoleMentions.filter(isValidSnowflake)),
      prefs.dmOptIn ? 1 : 0,
      prefs.updatedAt,
    )
    .run();

  return prefs;
}

export async function listManagerNotifications(
  db: D1Database,
  userId: string,
  guildId: string,
  limit = 40,
): Promise<{ inbox: ManagerNotificationItem[]; unreadCount: number }> {
  const [rows, countRow] = await Promise.all([
    db
      .prepare(
        `SELECT id, user_id, guild_id, issue_id, audit_event_id, category, severity,
                title, summary, read_at, created_at
         FROM manager_notifications
         WHERE user_id = ? AND guild_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .bind(userId, guildId, limit)
      .all<RawInboxRow>(),
    db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM manager_notifications
         WHERE user_id = ? AND guild_id = ? AND read_at IS NULL`,
      )
      .bind(userId, guildId)
      .first<{ count: number }>(),
  ]);

  return {
    inbox: rows.results.map((r) => ({
      id: r.id,
      guildId: r.guild_id,
      issueId: r.issue_id,
      auditEventId: r.audit_event_id,
      category: r.category,
      severity: r.severity,
      title: r.title,
      summary: r.summary,
      readAt: r.read_at,
      createdAt: r.created_at,
    })),
    unreadCount: countRow?.count ?? 0,
  };
}

export async function recordInAppTransitions(
  db: D1Database,
  params: {
    userId: string;
    guildId: string;
    transitions: IssueTransition[];
    auditEventId?: string | null;
    nowIso: string;
  },
): Promise<void> {
  if (params.transitions.length === 0) return;

  const prefs = await getNotificationPreferences(db, params.userId, params.guildId);

  for (const item of params.transitions) {
    if (item.transition === 'resolved') continue;
    if (prefs.mutedRules.includes(item.issue.ruleKey)) continue;
    if (!prefs.enabledSeverities.includes(item.issue.severity)) continue;

    const isUrgent =
      item.issue.ruleKey === 'missing-administrator' ||
      item.issue.ruleKey === 'bot-not-installed' ||
      item.issue.ruleKey === 'bot-role-not-first';

    if (isUrgent && !prefs.urgentAlertsEnabled) continue;

    const dedupeKey = `${item.issue.issueKey}:${item.transition}:${item.issue.lastSeenAt}`;
    await db
      .prepare(
        `INSERT OR IGNORE INTO manager_notifications (
           id, user_id, guild_id, issue_id, audit_event_id, category, severity,
           title, summary, dedupe_key, read_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      )
      .bind(
        `notif_${crypto.randomUUID()}`,
        params.userId,
        params.guildId,
        item.issue.id,
        params.auditEventId ?? item.issue.lastAuditEventId ?? null,
        isUrgent ? 'urgent_change' : 'issue_finding',
        item.issue.severity,
        item.transition === 'reopened' ? `Reopened: ${item.issue.title}` : item.issue.title,
        item.issue.reason,
        dedupeKey,
        params.nowIso,
      )
      .run();
  }
}

export async function markManagerNotificationRead(
  db: D1Database,
  userId: string,
  guildId: string,
  notificationId: string,
  nowIso: string,
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE manager_notifications
       SET read_at = COALESCE(read_at, ?)
       WHERE user_id = ? AND guild_id = ? AND id = ?`,
    )
    .bind(nowIso, userId, guildId, notificationId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function markAllManagerNotificationsRead(
  db: D1Database,
  userId: string,
  guildId: string,
  nowIso: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE manager_notifications
       SET read_at = ?
       WHERE user_id = ? AND guild_id = ? AND read_at IS NULL`,
    )
    .bind(nowIso, userId, guildId)
    .run();
}

export async function listNotificationDeliveries(
  db: D1Database,
  guildId: string,
  limit = 25,
): Promise<NotificationDeliveryRecord[]> {
  const res = await db
    .prepare(
      `SELECT id, guild_id, initiated_by_user_id, destination_type, destination_id,
              destination_label, category, transition_dedupe_key, payload_summary,
              allowed_role_ids_json, status, provider_message_id, error_message,
              attempt_count, created_at, updated_at
       FROM notification_deliveries
       WHERE guild_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .bind(guildId, limit)
    .all<RawDeliveryRow>();

  return res.results.map((r) => ({
    id: r.id,
    guildId: r.guild_id,
    destinationType: r.destination_type,
    destinationId: r.destination_id,
    destinationLabel: r.destination_label,
    category: r.category,
    payloadSummary: r.payload_summary,
    allowedRoleIds: safeParseArray<string>(r.allowed_role_ids_json, []),
    status: r.status,
    providerMessageId: r.provider_message_id,
    errorMessage: r.error_message,
    attemptCount: r.attempt_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function isWithinQuietHours(
  startHhMm: string | null,
  endHhMm: string | null,
  nowDate: Date = new Date(),
): boolean {
  if (!startHhMm || !endHhMm) return false;
  const parseMinutes = (hhmm: string): number | null => {
    const m = hhmm.match(/^(\d{2}):(\d{2})$/);
    if (!m) return null;
    const h = Number.parseInt(m[1], 10);
    const min = Number.parseInt(m[2], 10);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  };
  const start = parseMinutes(startHhMm);
  const end = parseMinutes(endHhMm);
  if (start === null || end === null || start === end) return false;

  const current = nowDate.getUTCHours() * 60 + nowDate.getUTCMinutes();
  if (start < end) {
    return current >= start && current < end;
  }
  // Spans midnight (e.g. 22:00 - 07:00 UTC)
  return current >= start || current < end;
}

export function buildCompactDigestPreview(params: {
  guildId: string;
  guildName: string;
  issues: GuildIssue[];
  appOrigin: string;
}): { headline: string; bodyLines: string[]; linkUrl: string } {
  const active = params.issues.filter((i) => i.status !== 'resolved');
  const linkUrl = `${params.appOrigin}/app/servers/${params.guildId}/issues`;
  if (active.length === 0) {
    return {
      headline: `Intendant status digest — ${params.guildName}`,
      bodyLines: [
        'All verified server readiness checks passed.',
        `Review dashboard: ${linkUrl}`,
      ],
      linkUrl,
    };
  }

  return {
    headline: `Intendant digest — ${params.guildName} (${active.length} active ${active.length === 1 ? 'issue' : 'issues'})`,
    bodyLines: [
      ...active.slice(0, 3).map((issue) => `- [${issue.severity}] ${issue.title}`),
      `Open Issues workspace (authority rechecked on load): ${linkUrl}`,
    ],
    linkUrl,
  };
}
