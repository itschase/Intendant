ALTER TABLE network_event_log_settings
  ADD COLUMN link_suspended INTEGER NOT NULL DEFAULT 0 CHECK (link_suspended IN (0, 1));

-- The prior dispatcher already respects next_attempt_at. A Worker rollback
-- keeps suspended rules dormant even if their base connection becomes active.
UPDATE network_event_log_settings
SET link_suspended = 1, next_attempt_at = 9007199254740991, revision = lower(hex(randomblob(16)))
WHERE link_owner_id IS NOT NULL AND EXISTS (
  SELECT 1 FROM server_network_peers p WHERE p.owner_guild_id = link_owner_id
    AND p.peer_guild_id = link_peer_id AND p.state <> 'active'
);
