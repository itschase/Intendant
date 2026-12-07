CREATE TABLE IF NOT EXISTS creator_hubs (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  hub_json TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
