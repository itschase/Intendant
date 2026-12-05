CREATE TABLE announcement_rules (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('join', 'leave', 'ban', 'boost')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  wait_for_screening INTEGER NOT NULL DEFAULT 1 CHECK (wait_for_screening IN (0, 1)),
  channel_id TEXT NOT NULL,
  template_id TEXT NOT NULL REFERENCES embed_templates(id),
  revision_id TEXT NOT NULL REFERENCES embed_template_revisions(id),
  published_by TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, id)
);

CREATE INDEX announcement_rules_event ON announcement_rules(guild_id, kind, enabled, id);

CREATE TABLE announcement_deliveries (
  guild_id TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  event_key TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  queued_at INTEGER NOT NULL,
  attempted_at INTEGER,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  discord_message_id TEXT,
  error_code TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'ambiguous', 'cancelled')),
  PRIMARY KEY (guild_id, rule_id, event_key),
  FOREIGN KEY (guild_id, rule_id) REFERENCES announcement_rules(guild_id, id) ON DELETE CASCADE
);

CREATE INDEX announcement_deliveries_pending ON announcement_deliveries(guild_id, status, queued_at);
CREATE INDEX community_event_inbox_subject ON community_event_inbox(guild_id, subject_id, observed_at DESC);

CREATE TABLE announcement_work (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, event_key),
  FOREIGN KEY (guild_id, event_key) REFERENCES community_event_inbox(guild_id, event_key) ON DELETE CASCADE
);

CREATE INDEX announcement_work_due ON announcement_work(due_at);
CREATE INDEX announcement_pending_global ON announcement_deliveries(status, queued_at);

CREATE TABLE announcement_guild_backoff (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  retry_at INTEGER NOT NULL
);
