CREATE TABLE guild_color_palettes (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  colors_json TEXT NOT NULL CHECK (json_valid(colors_json)),
  version INTEGER NOT NULL DEFAULT 1,
  updated_by_user_id TEXT NOT NULL,
  PRIMARY KEY (guild_id, id)
);