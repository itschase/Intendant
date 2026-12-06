CREATE INDEX auto_role_join_candidates ON community_event_inbox(kind, observed_at, guild_id);
CREATE INDEX auto_role_member_events ON community_event_inbox(guild_id, subject_id, kind, observed_at DESC);
CREATE TABLE auto_role_dispatch_backoff (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  resume_at INTEGER NOT NULL
);
CREATE INDEX auto_role_receipts_by_created ON community_auto_role_receipts(guild_id, created_at DESC);
