CREATE TABLE self_serve_role_panels (
  guild_id TEXT NOT NULL REFERENCES guilds(id),
  id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT,
  revision TEXT NOT NULL,
  settings_json TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  publishing_key TEXT,
  publishing_until INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id,id)
);

CREATE TABLE self_serve_role_grants (
  guild_id TEXT NOT NULL,
  panel_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  grant_reason TEXT NOT NULL,
  granted_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id,panel_id,member_id,role_id),
  FOREIGN KEY (guild_id,panel_id) REFERENCES self_serve_role_panels(guild_id,id) ON DELETE CASCADE
);

CREATE TABLE self_serve_role_claims (
  guild_id TEXT NOT NULL,
  panel_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  interaction_id TEXT NOT NULL,
  busy_until INTEGER NOT NULL,
  PRIMARY KEY (guild_id,panel_id,member_id),
  FOREIGN KEY (guild_id,panel_id) REFERENCES self_serve_role_panels(guild_id,id) ON DELETE CASCADE
);

CREATE INDEX self_serve_role_claim_expiry ON self_serve_role_claims(busy_until);
CREATE INDEX self_serve_role_grant_expiry ON self_serve_role_grants(granted_at);
