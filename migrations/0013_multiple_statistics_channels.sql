CREATE TABLE community_stats_counters_new (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  template TEXT NOT NULL,
  expected_name TEXT NOT NULL,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL DEFAULT 'ready' CHECK (outcome IN ('ready', 'pending', 'uncertain')),
  PRIMARY KEY (guild_id, channel_id)
) WITHOUT ROWID;

INSERT INTO community_stats_counters_new
  (guild_id, channel_id, template, expected_name, next_attempt_at, outcome)
SELECT guild_id, channel_id, template, expected_name, next_attempt_at, outcome
  FROM community_stats_counters;
DROP TABLE community_stats_counters;
ALTER TABLE community_stats_counters_new RENAME TO community_stats_counters;
