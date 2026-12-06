CREATE TABLE persistent_role_enrollments (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  enabled_since INTEGER NOT NULL,
  verified_join_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY (guild_id, member_id, role_id)
) WITHOUT ROWID;
CREATE INDEX persistent_role_enrollments_expiration ON persistent_role_enrollments(expires_at);
ALTER TABLE community_auto_role_receipts ADD COLUMN source TEXT NOT NULL DEFAULT 'auto' CHECK (source IN ('auto','persistent'));
