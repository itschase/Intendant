CREATE TABLE community_event_intake (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1))
);

CREATE TABLE community_event_inbox (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  observed_at INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  member_json TEXT,
  PRIMARY KEY (guild_id, event_key)
);

CREATE INDEX community_event_inbox_retention ON community_event_inbox(guild_id, received_at);
