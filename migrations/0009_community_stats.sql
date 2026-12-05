CREATE TABLE community_stats_settings (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  membership_since INTEGER
);

CREATE TABLE community_stats_membership_hours (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  bucket_start INTEGER NOT NULL,
  joins INTEGER NOT NULL DEFAULT 0,
  leaves INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, bucket_start)
) WITHOUT ROWID;

CREATE TABLE community_stats_receipts (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  event_digest TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('member_join', 'member_leave')),
  observed_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, event_digest)
) WITHOUT ROWID;

CREATE INDEX community_stats_receipts_age ON community_stats_receipts (guild_id, observed_at);

ALTER TABLE community_stats_settings ADD COLUMN messages_since INTEGER;
ALTER TABLE community_stats_settings ADD COLUMN voice_since INTEGER;
ALTER TABLE community_stats_settings ADD COLUMN exclusions_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE community_stats_settings ADD COLUMN exclusions_since INTEGER NOT NULL DEFAULT 0;

CREATE TABLE community_stats_activity_hours (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('messages', 'voice')),
  bucket_start INTEGER NOT NULL,
  total INTEGER NOT NULL,
  coverage_mask INTEGER NOT NULL,
  covered_minutes INTEGER NOT NULL CHECK (covered_minutes BETWEEN 1 AND 60),
  received_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, kind, bucket_start)
) WITHOUT ROWID;

CREATE TABLE community_stats_counters (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  template TEXT NOT NULL,
  expected_name TEXT NOT NULL,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL DEFAULT 'ready' CHECK (outcome IN ('ready', 'pending', 'uncertain'))
);
