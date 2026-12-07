-- Guild-scoped manual link groups. Publishing remains in the Studio receipt lane.
CREATE TABLE IF NOT EXISTS guild_content_bundles (
  guild_id TEXT NOT NULL,
  id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  bundle_json TEXT NOT NULL CHECK (json_valid(bundle_json)),
  updated_by_user_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (guild_id, id),
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_content_bundles_guild_recent
  ON guild_content_bundles (guild_id, updated_at DESC, id ASC);