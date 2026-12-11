CREATE TABLE channel_automation_settings (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  reaction TEXT,
  thread_name TEXT,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  last_message_id TEXT,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  claim_id TEXT,
  PRIMARY KEY (guild_id, channel_id),
  CHECK (enabled = 0 OR reaction IS NOT NULL OR thread_name IS NOT NULL)
);

CREATE TABLE channel_automation_receipts (
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('reaction', 'thread')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'applied', 'already_exists', 'blocked', 'failed', 'rate_limited',
    'unconfirmed', 'changed', 'emoji_unavailable', 'message_missing')),
  attempted_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, channel_id, message_id, action),
  FOREIGN KEY (guild_id, channel_id) REFERENCES channel_automation_settings(guild_id, channel_id) ON DELETE CASCADE
);

CREATE INDEX idx_channel_automation_receipts_time ON channel_automation_receipts(guild_id, channel_id, attempted_at DESC);
CREATE INDEX idx_channel_automation_guild_recent ON channel_automation_receipts(guild_id, attempted_at DESC, channel_id, action);
