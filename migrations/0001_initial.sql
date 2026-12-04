-- Intendant Phase 0 initial schema for Cloudflare D1
-- All Discord snowflake IDs are stored as TEXT.
-- Every tenant record is scoped by guild_id with supporting indexes.

CREATE TABLE IF NOT EXISTS guilds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon_hash TEXT,
  installed_at TEXT,
  last_diagnostic_at TEXT,
  last_diagnostic_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (last_diagnostic_status IN ('healthy', 'missing_permissions', 'not_installed', 'unavailable', 'unknown')),
  last_diagnostic_summary TEXT,
  bot_has_administrator INTEGER NOT NULL DEFAULT 0 CHECK (bot_has_administrator IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS guild_settings (
  guild_id TEXT PRIMARY KEY,
  diagnostics_enabled INTEGER NOT NULL DEFAULT 1 CHECK (diagnostics_enabled IN (0, 1)),
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY,
  code_verifier_encrypted TEXT NOT NULL,
  browser_nonce_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_oauth_states_expires
  ON oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  global_name TEXT,
  avatar_hash TEXT,
  access_token_encrypted TEXT NOT NULL,
  refresh_token_encrypted TEXT,
  token_expires_at INTEGER NOT NULL,
  csrf_token_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_expires
  ON sessions(user_id, expires_at);

CREATE TABLE IF NOT EXISTS guild_audit_events (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  interaction_id TEXT,
  source TEXT NOT NULL CHECK (source IN ('interaction', 'dashboard')),
  action TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (
    outcome IN (
      'ok',
      'denied',
      'missing_permissions',
      'not_installed',
      'disabled',
      'unavailable',
      'unknown'
    )
  ),
  summary TEXT NOT NULL,
  detail_json TEXT,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_interaction_unique
  ON guild_audit_events(interaction_id)
  WHERE interaction_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_guild_interaction_unique
  ON guild_audit_events(guild_id, interaction_id)
  WHERE interaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_guild_created
  ON guild_audit_events(guild_id, created_at DESC);
