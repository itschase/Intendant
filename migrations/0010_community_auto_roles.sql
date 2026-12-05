CREATE TABLE community_auto_role_settings (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  enabled_since INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE community_auto_role_receipts (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  member_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  config_revision INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('claimed', 'accepted', 'rejected', 'uncertain', 'skipped')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, event_key)
) WITHOUT ROWID;
