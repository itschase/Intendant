import { statsDayMs, statsHourMs, statsRetentionDays, type StatsMinuteEnvelope } from '../../shared/community-stats';
import { isValidSnowflake } from './http';

const minuteMs = 60_000;
const intakeAge = 24 * statsHourMs;
const settingsColumns = { messages: 'messages_since', voice: 'voice_since' } as const;
type Activity = keyof typeof settingsColumns;

export type ActivityMinute = Omit<StatsMinuteEnvelope, 'version' | 'type'>;

export async function setActivityStatsEnabled(db: D1Database, guildId: string, kind: Activity, enabled: boolean, now: number) {
  const column = settingsColumns[kind];
  await db.prepare(`INSERT INTO community_stats_settings (guild_id, ${column}) VALUES (?, ?)
    ON CONFLICT (guild_id) DO UPDATE SET ${column} =
      CASE WHEN excluded.${column} IS NULL THEN NULL
        ELSE COALESCE(community_stats_settings.${column}, excluded.${column}) END`)
    .bind(guildId, enabled ? now : null).run();
}

export async function setStatsExclusions(db: D1Database, guildId: string, channels: string[], now: number) {
  await db.prepare(`INSERT INTO community_stats_settings (guild_id, exclusions_json, exclusions_since)
    VALUES (?, ?, ?) ON CONFLICT (guild_id) DO UPDATE SET
    exclusions_json = excluded.exclusions_json, exclusions_since = excluded.exclusions_since
    WHERE community_stats_settings.exclusions_json <> excluded.exclusions_json`)
    .bind(guildId, JSON.stringify([...new Set(channels)].sort()), now).run();
}

export function validActivityMinute(batch: ActivityMinute, now: number) {
  const { guildId, kind, minute, channels } = batch;
  if (!isValidSnowflake(guildId) || !Object.hasOwn(settingsColumns, kind) ||
      !Number.isSafeInteger(minute) || minute % minuteMs !== 0 || minute < now - intakeAge ||
      minute + minuteMs > now || !Array.isArray(channels) || channels.length > 60 ||
      !channels.every((row) => row && typeof row.channelId === 'string' && isValidSnowflake(row.channelId) &&
        Number.isSafeInteger(row.total) && row.total >= 0) ||
      new Set(channels.map((row) => row.channelId)).size !== channels.length) return false;
  const total = channels.reduce((sum, channel) => sum + channel.total, 0);
  // Bound a guild's per-minute contribution even if a collector malfunctions.
  return total <= (kind === 'messages' ? 20_000 : 100_000 * minuteMs);
}

/** One finalized minute per guild and metric from a single authenticated collector.
 * Call only for a complete observation window. Store totals and coverage, with no channel or member IDs in observations. */
export async function ingestActivityMinute(db: D1Database, batch: ActivityMinute, now: number) {
  if (!validActivityMinute(batch, now)) return false;
  const { guildId, kind, minute, channels } = batch;
  const clock = settingsColumns[kind];
  const bucket = Math.floor(minute / statsHourMs) * statsHourMs;
  const result = await db.prepare(`INSERT INTO community_stats_activity_hours
      (guild_id, kind, bucket_start, total, coverage_mask, covered_minutes, received_at)
    SELECT guild_id, ?, ?, COALESCE((
      SELECT SUM(json_extract(item.value, '$.total')) FROM json_each(?) AS item
      WHERE json_extract(item.value, '$.channelId') NOT IN (SELECT value FROM json_each(exclusions_json))
    ), 0), 1 << ?, 1, ?
    FROM community_stats_settings WHERE guild_id = ? AND ${clock} <= ? AND exclusions_since <= ?
      AND EXISTS (SELECT 1 FROM community_event_intake WHERE guild_id = community_stats_settings.guild_id AND enabled = 1)
    ON CONFLICT (guild_id, kind, bucket_start) DO UPDATE SET
      total = total + excluded.total,
      coverage_mask = coverage_mask | excluded.coverage_mask,
      covered_minutes = covered_minutes + 1,
      received_at = MAX(received_at, excluded.received_at)
    WHERE (coverage_mask & excluded.coverage_mask) = 0`)
    .bind(kind, bucket, JSON.stringify(channels), (minute - bucket) / minuteMs, now, guildId, minute, minute).run();
  return result.meta.changes === 1;
}

export async function readActivityStats(db: D1Database, guildId: string, from: number, until: number, now: number) {
  const [settings, data, freshness] = await db.batch([
    db.prepare('SELECT messages_since, voice_since, exclusions_json FROM community_stats_settings WHERE guild_id = ?').bind(guildId),
    db.prepare(`SELECT kind, bucket_start, covered_minutes, total FROM community_stats_activity_hours
      WHERE guild_id = ? AND bucket_start >= ? AND bucket_start < ? ORDER BY bucket_start`)
      .bind(guildId, Math.max(from, Math.floor((now - statsRetentionDays * statsDayMs) / statsHourMs) * statsHourMs), until),
    db.prepare('SELECT MAX(received_at) AS last_received_at FROM community_stats_activity_hours WHERE guild_id = ?').bind(guildId),
  ]);
  const rows = data.results as Array<{ kind: Activity; bucket_start: number; covered_minutes: number; total: number }>;
  const buckets = (kind: Activity) => rows.filter((row) => row.kind === kind)
    .map(({ bucket_start, covered_minutes, total }) => ({ bucket_start, covered_minutes, total }));
  const status = settings.results[0] as { messages_since: number | null; voice_since: number | null; exclusions_json: string } | undefined;
  const recent = freshness.results[0] as { last_received_at: number | null } | undefined;
  return { messages: buckets('messages'), voice: buckets('voice'), messagesSince: status?.messages_since ?? null,
    voiceSince: status?.voice_since ?? null, excludedChannels: JSON.parse(status?.exclusions_json ?? '[]') as string[],
    lastReceivedAt: recent?.last_received_at ?? null };
}

export async function pruneActivityStats(db: D1Database, guildId: string, now: number) {
  await db.prepare(`DELETE FROM community_stats_activity_hours WHERE guild_id = ? AND (kind, bucket_start) IN (
      SELECT kind, bucket_start FROM community_stats_activity_hours WHERE guild_id = ? AND bucket_start < ?
      ORDER BY bucket_start LIMIT 500)`).bind(guildId, guildId,
    Math.floor((now - statsRetentionDays * statsDayMs) / statsHourMs) * statsHourMs).run();
}
