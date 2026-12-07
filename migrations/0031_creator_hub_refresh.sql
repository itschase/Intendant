-- Daily refresh opt-in, one bounded indexed queue, and one verified existing publication per hub.
CREATE TABLE creator_hub_refresh (
  guild_id TEXT PRIMARY KEY REFERENCES creator_hubs(guild_id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  next_check_ms INTEGER NOT NULL,
  last_checked_ms INTEGER,
  last_success_ms INTEGER,
  status TEXT NOT NULL CHECK (status IN ('pending','updated','unchanged','source_unavailable','republish_required','delivery_failed','no_sources')),
  publication_id TEXT,
  publication_version INTEGER,
  publication_snapshot TEXT,
  cache_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(cache_json)),
  lease_id TEXT,
  lease_until_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_creator_hub_refresh_due ON creator_hub_refresh(next_check_ms, guild_id) WHERE enabled = 1;
