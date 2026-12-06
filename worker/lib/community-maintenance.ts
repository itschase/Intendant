import { reactionRoleRetentionMs } from './reaction-roles';
import { communityInboxRetentionMs } from '../../shared/community-ingest-auth';
import { statsDayMs, statsHourMs, statsRetentionDays } from '../../shared/community-stats';
import type { Env } from '../types';

export async function runCommunityMaintenance(env: Env, now = Date.now()) {
  if (env.COMMUNITY_MAINTENANCE_ENABLED !== 'true') return;
  const { DB: db } = env;
  const bucketCutoff = Math.floor((now - statsRetentionDays * statsDayMs) / statsHourMs) * statsHourMs;
  await db.batch([
    db.prepare(`DELETE FROM reaction_role_work WHERE (guild_id, event_key) IN (
      SELECT guild_id, event_key FROM reaction_role_work WHERE received_at <= ? ORDER BY received_at LIMIT 500
    )`).bind(now - reactionRoleRetentionMs),
    db.prepare(`DELETE FROM persistent_role_enrollments WHERE (guild_id, member_id, role_id) IN (
      SELECT guild_id, member_id, role_id FROM persistent_role_enrollments WHERE expires_at <= ?
      ORDER BY expires_at LIMIT 500)`).bind(now),
    db.prepare(`DELETE FROM community_auto_role_receipts WHERE (guild_id, event_key, role_id) IN (
      SELECT guild_id, event_key, role_id FROM community_auto_role_receipts WHERE created_at < ?
      ORDER BY created_at LIMIT 500)`).bind(now - communityInboxRetentionMs),
    db.prepare(`DELETE FROM community_event_inbox WHERE rowid IN (
      SELECT rowid FROM community_event_inbox WHERE received_at <= ? ORDER BY received_at LIMIT 500)`)
      .bind(now - communityInboxRetentionMs),
    db.prepare(`DELETE FROM community_stats_receipts WHERE (guild_id, event_digest) IN (
      SELECT guild_id, event_digest FROM community_stats_receipts WHERE observed_at < ?
      ORDER BY observed_at LIMIT 500)`).bind(now - communityInboxRetentionMs),
    db.prepare(`DELETE FROM community_stats_membership_hours WHERE (guild_id, bucket_start) IN (
      SELECT guild_id, bucket_start FROM community_stats_membership_hours WHERE bucket_start < ?
      ORDER BY bucket_start LIMIT 500)`).bind(bucketCutoff),
    db.prepare(`DELETE FROM community_stats_activity_hours WHERE (guild_id, kind, bucket_start) IN (
      SELECT guild_id, kind, bucket_start FROM community_stats_activity_hours WHERE bucket_start < ?
      ORDER BY bucket_start LIMIT 500)`).bind(bucketCutoff),
  ]);
}
