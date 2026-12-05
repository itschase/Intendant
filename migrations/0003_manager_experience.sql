-- Intendant Manager Experience schema extension
-- Adds OAuth deep-link return binding, guild media hashes, persistent issues,
-- per-manager notification inbox/preferences/deliveries, and appearance settings.

ALTER TABLE oauth_states ADD COLUMN return_to TEXT;

ALTER TABLE guilds ADD COLUMN banner_hash TEXT;
ALTER TABLE guilds ADD COLUMN splash_hash TEXT;

CREATE TABLE IF NOT EXISTS guild_issues (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  issue_key TEXT NOT NULL,
  rule_key TEXT NOT NULL,
  target_id TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('error', 'warning', 'unknown')),
  status TEXT NOT NULL CHECK (status IN ('open', 'acknowledged', 'resolved', 'reopened')),
  title TEXT NOT NULL,
  affected_target TEXT,
  reason TEXT NOT NULL,
  expected_result TEXT NOT NULL,
  observed_result TEXT NOT NULL,
  suggested_fix TEXT NOT NULL,
  evidence_json TEXT,
  stale INTEGER NOT NULL DEFAULT 0 CHECK (stale IN (0, 1)),
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_verified_at TEXT,
  acknowledged_at TEXT,
  acknowledged_by_user_id TEXT,
  resolved_at TEXT,
  reopened_at TEXT,
  last_audit_event_id TEXT,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_guild_issues_key
  ON guild_issues(guild_id, issue_key);

CREATE INDEX IF NOT EXISTS idx_guild_issues_status
  ON guild_issues(guild_id, status, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT NOT NULL,
  guild_id TEXT NOT NULL,
  enabled_severities_json TEXT NOT NULL,
  muted_rules_json TEXT NOT NULL,
  cadence TEXT NOT NULL DEFAULT 'realtime' CHECK (cadence IN ('realtime', 'daily', 'weekly', 'disabled')),
  quiet_hours_start TEXT,
  quiet_hours_end TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  staff_channel_id TEXT,
  staff_channel_name TEXT,
  staff_channel_enabled INTEGER NOT NULL DEFAULT 0 CHECK (staff_channel_enabled IN (0, 1)),
  urgent_alerts_enabled INTEGER NOT NULL DEFAULT 1 CHECK (urgent_alerts_enabled IN (0, 1)),
  allow_role_mentions_json TEXT NOT NULL DEFAULT '[]',
  dm_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (dm_opt_in IN (0, 1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, guild_id)
);

CREATE TABLE IF NOT EXISTS manager_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  guild_id TEXT NOT NULL,
  issue_id TEXT,
  audit_event_id TEXT,
  category TEXT NOT NULL CHECK (category IN ('urgent_change', 'issue_finding', 'digest', 'system')),
  severity TEXT NOT NULL CHECK (severity IN ('error', 'warning', 'unknown')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  dedupe_key TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mgr_notif_dedupe
  ON manager_notifications(user_id, guild_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mgr_notif_inbox
  ON manager_notifications(user_id, guild_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  initiated_by_user_id TEXT NOT NULL,
  destination_type TEXT NOT NULL CHECK (destination_type IN ('staff_channel', 'discord_dm')),
  destination_id TEXT NOT NULL,
  destination_label TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('test', 'digest', 'urgent_alert')),
  transition_dedupe_key TEXT,
  payload_summary TEXT NOT NULL,
  allowed_role_ids_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed', 'ambiguous', 'blocked_disabled', 'blocked_permissions', 'rate_limited')),
  provider_message_id TEXT,
  error_message TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_delivery_dedupe
  ON notification_deliveries(guild_id, destination_id, transition_dedupe_key)
  WHERE transition_dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notif_delivery_guild
  ON notification_deliveries(guild_id, created_at DESC);

CREATE TABLE IF NOT EXISTS guild_appearance_settings (
  guild_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 1,
  preset_id TEXT NOT NULL DEFAULT 'neutral_graphite',
  surface_style TEXT NOT NULL DEFAULT 'solid',
  background_pattern TEXT NOT NULL DEFAULT 'none',
  custom_background_url TEXT,
  avatar_frame TEXT NOT NULL DEFAULT 'rounded',
  profile_effect TEXT NOT NULL DEFAULT 'none',
  reduced_motion_fallback INTEGER NOT NULL DEFAULT 1 CHECK (reduced_motion_fallback IN (0, 1)),
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);
