CREATE TABLE reaction_role_rules (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  emoji_key TEXT NOT NULL,
  role_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  enabled_since INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (guild_id, channel_id, message_id, emoji_key)
) WITHOUT ROWID;
CREATE TABLE reaction_role_work (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  emoji_key TEXT NOT NULL,
  member_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  observed_at INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  revision TEXT NOT NULL,
  cancelled_at INTEGER,
  status TEXT NOT NULL CHECK (status IN ('pending', 'claimed', 'accepted', 'rejected', 'uncertain', 'cancelled', 'skipped')),
  PRIMARY KEY (guild_id, event_key)
) WITHOUT ROWID;
CREATE INDEX reaction_role_due ON reaction_role_work(status, observed_at, guild_id);
CREATE INDEX reaction_role_message_work ON reaction_role_work(guild_id, channel_id, message_id, status);
CREATE INDEX reaction_role_work_retention ON reaction_role_work(received_at);
