import { communityEventKey, isCommunityEvent, type CommunityEvent } from '../../shared/community-events';

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;
const receiptWindowMs = 7 * dayMs;
const retentionMs = 90 * dayMs;

/** Caller must supply a validated, authorized guild and the server clock. */
export async function setMembershipStatsEnabled(db: D1Database, guildId: string, enabled: boolean, now: number) {
  await db.prepare(`INSERT INTO community_stats_settings (guild_id, membership_since)
    VALUES (?, ?)
    ON CONFLICT (guild_id) DO UPDATE SET
      membership_since = CASE WHEN excluded.membership_since IS NULL THEN NULL
        ELSE COALESCE(community_stats_settings.membership_since, excluded.membership_since) END`)
    .bind(guildId, enabled ? now : null).run();
}

/** Only trusted intake calls this. Records a digest and two hourly counters, without a member ID. */
export async function collectMembershipStats(db: D1Database, event: CommunityEvent, now: number,
  requireIntake = false): Promise<boolean> {
  if (!isCommunityEvent(event) || (event.kind !== 'member_join' && event.kind !== 'member_leave') ||
      event.observedAt < now - receiptWindowMs || event.observedAt > now) return false;
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(
    JSON.stringify([event.guildId, communityEventKey(event)]),
  ));
  const digest = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const [receipt] = await db.batch([
    db.prepare(`INSERT INTO community_stats_receipts (guild_id, event_digest, kind, observed_at)
      SELECT guild_id, ?, ?, ? FROM community_stats_settings
      WHERE guild_id = ? AND membership_since <= ?
      ${requireIntake ? 'AND EXISTS (SELECT 1 FROM community_event_intake WHERE guild_id = community_stats_settings.guild_id AND enabled = 1)' : ''}
      ON CONFLICT (guild_id, event_digest) DO NOTHING`)
      .bind(digest, event.kind, event.observedAt, event.guildId, event.observedAt),
    db.prepare(`INSERT INTO community_stats_membership_hours (guild_id, bucket_start, joins, leaves)
      SELECT ?, ?, ?, ? WHERE changes() = 1
      ON CONFLICT (guild_id, bucket_start) DO UPDATE SET
        joins = joins + excluded.joins, leaves = leaves + excluded.leaves`)
      .bind(event.guildId, Math.floor(event.observedAt / hourMs) * hourMs,
        Number(event.kind === 'member_join'), Number(event.kind === 'member_leave')),
  ]);
  return receipt.meta.changes === 1;
}

export async function readMembershipStats(db: D1Database, guildId: string, from: number, until: number, now: number) {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(until) || from < 0 || from >= until ||
      from % hourMs !== 0 || until % hourMs !== 0 || until - from > retentionMs ||
      until > Math.ceil(now / hourMs) * hourMs) throw new RangeError('Choose UTC hour boundaries within a 90-day range.');
  const [settings, counts] = await db.batch([
    db.prepare('SELECT membership_since FROM community_stats_settings WHERE guild_id = ?').bind(guildId),
    db.prepare(`SELECT bucket_start, joins, leaves FROM community_stats_membership_hours
      WHERE guild_id = ? AND bucket_start >= ? AND bucket_start >= ? AND bucket_start < ? ORDER BY bucket_start`)
      .bind(guildId, from, Math.max(0, Math.floor((now - retentionMs) / hourMs) * hourMs), until),
  ]);
  // Missing observations are omitted. Their absence cannot distinguish downtime from zero activity.
  const status = settings.results[0] as { membership_since: number | null } | undefined;
  const buckets = counts.results as Array<{ bucket_start: number; joins: number; leaves: number }>;
  return { collectingSince: status?.membership_since ?? null, buckets };
}

/** Bounded maintenance for an authorized tenant. An expired receipt cannot be re-ingested. */
export async function pruneMembershipStats(db: D1Database, guildId: string, now: number) {
  await db.batch([
    db.prepare(`DELETE FROM community_stats_receipts WHERE guild_id = ? AND event_digest IN (
      SELECT event_digest FROM community_stats_receipts WHERE guild_id = ? AND observed_at < ?
      ORDER BY observed_at LIMIT 500)`).bind(guildId, guildId, now - receiptWindowMs),
    db.prepare('DELETE FROM community_stats_membership_hours WHERE guild_id = ? AND bucket_start < ?')
      .bind(guildId, Math.floor((now - retentionMs) / hourMs) * hourMs),
  ]);
}

/** Disables collection, then removes only the authorized tenant's stats in the same transaction. */
export async function purgeMembershipStats(db: D1Database, guildId: string) {
  await db.batch([
    db.prepare('DELETE FROM community_stats_settings WHERE guild_id = ?').bind(guildId),
    db.prepare('DELETE FROM community_stats_membership_hours WHERE guild_id = ?').bind(guildId),
    db.prepare('DELETE FROM community_stats_receipts WHERE guild_id = ?').bind(guildId),
    db.prepare('DELETE FROM community_stats_activity_hours WHERE guild_id = ?').bind(guildId),
  ]);
}
