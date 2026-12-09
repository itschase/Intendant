-- Full settings history starts with the first settings save after this migration.
-- Message revisions remain immutable in Embed Studio; no second message blob or backfill.
CREATE TABLE announcement_settings_history (
  version INTEGER PRIMARY KEY,
  guild_id TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  enabled INTEGER NOT NULL,
  wait_for_screening INTEGER NOT NULL,
  dm_enabled INTEGER NOT NULL,
  channel_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  artwork_json TEXT,
  FOREIGN KEY (guild_id, rule_id) REFERENCES announcement_rules (guild_id, id) ON DELETE CASCADE
);
CREATE INDEX announcement_settings_history_event
  ON announcement_settings_history (guild_id, rule_id, version DESC);
