ALTER TABLE channel_automation_settings ADD COLUMN reaction_set_json TEXT;
ALTER TABLE channel_automation_settings ADD COLUMN cooldown_ms INTEGER NOT NULL DEFAULT 30000
  CHECK (cooldown_ms BETWEEN 30000 AND 3600000);
ALTER TABLE channel_automation_settings ADD COLUMN advanced_enabled INTEGER CHECK (advanced_enabled IN (0, 1));

ALTER TABLE channel_automation_receipts ADD COLUMN emoji TEXT;

CREATE TABLE channel_automation_extra_reactions (
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'applied', 'blocked', 'failed', 'rate_limited',
    'unconfirmed', 'changed', 'emoji_unavailable', 'message_missing')),
  attempted_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, channel_id, message_id, emoji),
  FOREIGN KEY (guild_id, channel_id) REFERENCES channel_automation_settings(guild_id, channel_id) ON DELETE CASCADE
);

CREATE INDEX idx_channel_extra_reactions_time ON channel_automation_extra_reactions(guild_id, channel_id, attempted_at DESC);
CREATE INDEX idx_channel_extra_reactions_recent ON channel_automation_extra_reactions(guild_id, attempted_at DESC, channel_id);
