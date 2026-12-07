CREATE TABLE brand_kits (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  PRIMARY KEY (guild_id, id)
);

CREATE TABLE brand_kit_revisions (
  guild_id TEXT NOT NULL,
  kit_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 30),
  draft_json TEXT NOT NULL CHECK (json_valid(draft_json)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (guild_id, kit_id, version),
  FOREIGN KEY (guild_id, kit_id) REFERENCES brand_kits(guild_id, id) ON DELETE CASCADE
);

CREATE TABLE brand_kit_placements (
  guild_id TEXT NOT NULL,
  surface TEXT NOT NULL CHECK (surface IN ('studio', 'creator-hub', 'directory')),
  target TEXT NOT NULL,
  kit_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  overrides_json TEXT NOT NULL CHECK (json_valid(overrides_json)),
  generation INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (guild_id, surface, target),
  FOREIGN KEY (guild_id, kit_id, version) REFERENCES brand_kit_revisions(guild_id, kit_id, version) ON DELETE CASCADE
);
