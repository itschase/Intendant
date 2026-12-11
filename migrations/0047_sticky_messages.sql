CREATE TABLE IF NOT EXISTS sticky_messages (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 1800),
  interval_ms INTEGER NOT NULL CHECK(interval_ms BETWEEN 60000 AND 3600000),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0, 1)),
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_event_id TEXT,
  last_attempt_at INTEGER NOT NULL DEFAULT 0,
  backoff_until INTEGER NOT NULL DEFAULT 0,
  last_message_id TEXT,
  old_message_id TEXT,
  state TEXT NOT NULL DEFAULT 'idle' CHECK(state IN ('idle', 'posting', 'cleanup', 'uncertain')),
  PRIMARY KEY(guild_id, channel_id)
);
