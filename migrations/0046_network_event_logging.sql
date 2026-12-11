CREATE TABLE network_event_log_settings (
  source_guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('member_join', 'member_leave', 'ban_add', 'ban_remove')),
  target_guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  link_owner_id TEXT,
  link_peer_id TEXT,
  revision TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  last_attempt_at INTEGER,
  last_outcome TEXT CHECK (last_outcome IN ('sent', 'blocked', 'failed', 'unconfirmed', 'rate_limited')),
  PRIMARY KEY (source_guild_id, kind),
  FOREIGN KEY (link_owner_id, link_peer_id) REFERENCES server_network_peers(owner_guild_id, peer_guild_id) ON DELETE CASCADE,
  CHECK (
    (source_guild_id = target_guild_id AND link_owner_id IS NULL AND link_peer_id IS NULL)
    OR (source_guild_id <> target_guild_id AND link_owner_id IS NOT NULL AND link_peer_id IS NOT NULL
      AND ((link_owner_id = source_guild_id AND link_peer_id = target_guild_id)
        OR (link_peer_id = source_guild_id AND link_owner_id = target_guild_id)))
  )
);

CREATE INDEX idx_network_event_logs_link ON network_event_log_settings(link_owner_id, link_peer_id);
