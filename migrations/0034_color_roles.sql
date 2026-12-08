CREATE TABLE color_role_groups (
  guild_id TEXT NOT NULL REFERENCES guilds(id),
  id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  settings_json TEXT NOT NULL,
  style_hash TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  publishing_key TEXT,
  publishing_until INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, id)
);

CREATE TABLE color_role_pages (
  guild_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  page_index INTEGER NOT NULL CHECK (page_index >= 0),
  message_id TEXT,
  attachment_name TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  PRIMARY KEY (guild_id, group_id, page_index),
  FOREIGN KEY (guild_id, group_id) REFERENCES color_role_groups(guild_id, id) ON DELETE CASCADE
);

CREATE INDEX color_role_pages_msg_lookup ON color_role_pages(guild_id, message_id);

CREATE TABLE color_role_grants (
  guild_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  grant_reason TEXT NOT NULL,
  granted_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, group_id, member_id, role_id),
  FOREIGN KEY (guild_id, group_id) REFERENCES color_role_groups(guild_id, id) ON DELETE CASCADE
);

CREATE TABLE color_role_claims (
  guild_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  event_key TEXT NOT NULL,
  session_id TEXT,
  sequence INTEGER,
  observed_at INTEGER NOT NULL DEFAULT 0,
  busy_until INTEGER NOT NULL,
  PRIMARY KEY (guild_id, group_id, member_id),
  FOREIGN KEY (guild_id, group_id) REFERENCES color_role_groups(guild_id, id) ON DELETE CASCADE
);

CREATE INDEX color_role_claim_expiry ON color_role_claims(busy_until);
CREATE INDEX color_role_grant_expiry ON color_role_grants(granted_at);
