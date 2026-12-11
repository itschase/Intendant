-- Drafts are inert. Their keys survive disconnect so the current owners can
-- review a saved definition if they explicitly re-establish the exact link.
CREATE TABLE network_role_rule_drafts (
  source_guild_id TEXT NOT NULL,
  owner_guild_id TEXT NOT NULL,
  peer_guild_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  rules_json TEXT NOT NULL CHECK (json_valid(rules_json) AND json_type(rules_json) = 'array'),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (source_guild_id, owner_guild_id, peer_guild_id),
  CHECK (owner_guild_id <> peer_guild_id AND source_guild_id IN (owner_guild_id, peer_guild_id))
) WITHOUT ROWID;

CREATE TABLE network_role_preview_limits (
  guild_id TEXT PRIMARY KEY NOT NULL,
  hour INTEGER NOT NULL,
  used INTEGER NOT NULL CHECK (used BETWEEN 1 AND 20)
) WITHOUT ROWID;
