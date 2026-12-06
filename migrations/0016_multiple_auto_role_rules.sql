-- Each ordinary-role rule has a distinct revision and each join/role pair a distinct receipt.
ALTER TABLE community_auto_role_settings RENAME TO auto_role_settings_previous;
CREATE TABLE community_auto_role_settings (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  enabled_since INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (guild_id, role_id)
) WITHOUT ROWID;
INSERT INTO community_auto_role_settings SELECT * FROM auto_role_settings_previous;
DROP TABLE auto_role_settings_previous;

ALTER TABLE community_auto_role_receipts RENAME TO auto_role_receipts_previous;
CREATE TABLE community_auto_role_receipts (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  member_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  config_revision INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('claimed', 'accepted', 'rejected', 'uncertain', 'skipped')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, event_key, role_id)
) WITHOUT ROWID;
INSERT INTO community_auto_role_receipts SELECT * FROM auto_role_receipts_previous;
DROP TABLE auto_role_receipts_previous;
CREATE INDEX auto_role_receipts_by_created ON community_auto_role_receipts(guild_id, created_at DESC);
CREATE INDEX auto_role_receipts_retention ON community_auto_role_receipts(created_at);