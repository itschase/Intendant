CREATE TABLE server_networks (
  owner_guild_id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80)
);

CREATE TABLE server_network_peers (
  owner_guild_id TEXT NOT NULL REFERENCES server_networks(owner_guild_id),
  peer_guild_id TEXT NOT NULL CHECK (peer_guild_id <> owner_guild_id),
  state TEXT NOT NULL CHECK (state IN ('pending', 'active', 'paused')),
  owner_directory INTEGER NOT NULL DEFAULT 0 CHECK (owner_directory IN (0, 1)),
  peer_directory INTEGER NOT NULL DEFAULT 0 CHECK (peer_directory IN (0, 1)),
  directory_label TEXT CHECK (directory_label IS NULL OR length(directory_label) BETWEEN 1 AND 100),
  PRIMARY KEY (owner_guild_id, peer_guild_id)
);

CREATE INDEX idx_server_network_peers_inbound ON server_network_peers(peer_guild_id, owner_guild_id);
