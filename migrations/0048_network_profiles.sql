CREATE TABLE network_workspace_profiles (
  owner_guild_id TEXT PRIMARY KEY NOT NULL REFERENCES server_networks(owner_guild_id) ON DELETE CASCADE,
  display_name TEXT CHECK (display_name IS NULL OR length(display_name) BETWEEN 1 AND 80),
  description TEXT NOT NULL CHECK (length(description) <= 280),
  accent_hex TEXT CHECK (
    accent_hex IS NULL OR
    (length(accent_hex) = 7 AND substr(accent_hex, 1, 1) = '#' AND substr(accent_hex, 2) NOT GLOB '*[^0-9A-F]*')
  ),
  version INTEGER NOT NULL CHECK (version >= 1)
);

CREATE TABLE network_local_server_profiles (
  guild_id TEXT PRIMARY KEY NOT NULL,
  label TEXT CHECK (label IS NULL OR length(label) BETWEEN 1 AND 80),
  description TEXT NOT NULL CHECK (length(description) <= 280),
  version INTEGER NOT NULL CHECK (version >= 1)
);
