ALTER TABLE community_stats_counters ADD COLUMN refresh_due_at INTEGER;
ALTER TABLE community_stats_counters ADD COLUMN refresh_interval_minutes INTEGER
  CHECK (refresh_interval_minutes IS NULL OR refresh_interval_minutes BETWEEN 15 AND 1440);
ALTER TABLE community_stats_counters ADD COLUMN refresh_owner_id TEXT;
ALTER TABLE community_stats_counters ADD COLUMN refresh_error TEXT;
CREATE INDEX scheduled_counter_refresh_due ON community_stats_counters(refresh_due_at, guild_id)
  WHERE refresh_due_at IS NOT NULL;
