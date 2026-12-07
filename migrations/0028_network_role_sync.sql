CREATE TABLE network_role_mappings (
  id TEXT PRIMARY KEY NOT NULL,
  owner_guild_id TEXT NOT NULL,
  peer_guild_id TEXT NOT NULL,
  source_guild_id TEXT NOT NULL CHECK (source_guild_id IN (owner_guild_id, peer_guild_id)),
  target_guild_id TEXT NOT NULL CHECK (target_guild_id IN (owner_guild_id, peer_guild_id) AND target_guild_id <> source_guild_id),
  source_role_id TEXT NOT NULL CHECK (source_role_id <> source_guild_id),
  target_role_id TEXT NOT NULL CHECK (target_role_id <> target_guild_id),
  source_owner_id TEXT NOT NULL,
  target_owner_id TEXT,
  FOREIGN KEY (owner_guild_id, peer_guild_id) REFERENCES server_network_peers(owner_guild_id, peer_guild_id) ON DELETE CASCADE,
  UNIQUE (owner_guild_id, peer_guild_id, source_guild_id, source_role_id, target_role_id)
);

CREATE INDEX idx_network_role_source ON network_role_mappings(source_guild_id, id);
CREATE INDEX idx_network_role_target ON network_role_mappings(target_guild_id, id);

CREATE TABLE network_role_sync_attempts (
  id TEXT PRIMARY KEY NOT NULL,
  mapping_id TEXT NOT NULL,
  target_guild_id TEXT NOT NULL,
  member_id TEXT,
  started_ms INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'applied', 'rejected', 'uncertain'))
);

CREATE INDEX idx_network_role_target_budget ON network_role_sync_attempts(target_guild_id, started_ms);
CREATE INDEX idx_network_role_member_attempt ON network_role_sync_attempts(mapping_id, member_id, started_ms);
