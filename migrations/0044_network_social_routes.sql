-- Network destinations have their own rule ID, local template snapshot and delivery history.
ALTER TABLE social_alert_rules ADD COLUMN network_source_rule_id TEXT;
ALTER TABLE social_alert_rules ADD COLUMN network_enabled INTEGER NOT NULL DEFAULT 0 CHECK (network_enabled IN (0, 1));
ALTER TABLE social_alert_rules ADD COLUMN network_owner_guild_id TEXT;
ALTER TABLE social_alert_rules ADD COLUMN network_configured_at TEXT;
CREATE UNIQUE INDEX idx_social_network_destination ON social_alert_rules(network_source_rule_id, guild_id)
  WHERE network_source_rule_id IS NOT NULL;
CREATE INDEX idx_social_network_owner ON social_alert_rules(network_owner_guild_id)
  WHERE network_owner_guild_id IS NOT NULL;
