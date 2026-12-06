-- Guild moderation settings and numbered moderation case log

CREATE TABLE IF NOT EXISTS moderation_settings (
  guild_id TEXT PRIMARY KEY,
  log_channel_id TEXT,
  log_channel_name TEXT,
  dm_on_warn INTEGER NOT NULL DEFAULT 1 CHECK (dm_on_warn IN (0, 1)),
  dm_on_timeout INTEGER NOT NULL DEFAULT 1 CHECK (dm_on_timeout IN (0, 1)),
  dm_on_kick INTEGER NOT NULL DEFAULT 0 CHECK (dm_on_kick IN (0, 1)),
  dm_on_ban INTEGER NOT NULL DEFAULT 0 CHECK (dm_on_ban IN (0, 1)),
  warn_auto_timeout_threshold INTEGER NOT NULL DEFAULT 0 CHECK (warn_auto_timeout_threshold BETWEEN 0 AND 20),
  warn_auto_timeout_minutes INTEGER NOT NULL DEFAULT 60 CHECK (warn_auto_timeout_minutes BETWEEN 1 AND 40320),
  updated_by_user_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS moderation_cases (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  case_number INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban')),
  target_user_id TEXT NOT NULL,
  target_username TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  reason TEXT NOT NULL,
  duration_minutes INTEGER,
  expires_at TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  dm_status TEXT NOT NULL DEFAULT 'not_requested' CHECK (dm_status IN ('not_requested', 'sent', 'dm_closed', 'failed')),
  log_message_id TEXT,
  parent_case_id TEXT,
  revoked_at TEXT,
  revoked_by_user_id TEXT,
  revoked_by_label TEXT,
  revoke_reason TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_moderation_cases_guild_number
  ON moderation_cases(guild_id, case_number);

CREATE INDEX IF NOT EXISTS idx_moderation_cases_guild_created
  ON moderation_cases(guild_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_moderation_cases_target
  ON moderation_cases(guild_id, target_user_id, action, active);
