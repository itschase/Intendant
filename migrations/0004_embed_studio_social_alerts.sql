-- Intendant Embed Studio, Webhook Publishing, Bot Profile & Social Alerts schema
-- Append-only migration following 0003_manager_experience.sql.
-- Every server-scoped record enforces guild_id isolation and cascading cleanup.

CREATE TABLE IF NOT EXISTS embed_templates (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'custom'
    CHECK (category IN ('announcement', 'creator_activity', 'custom')),
  message_mode TEXT NOT NULL DEFAULT 'classic'
    CHECK (message_mode IN ('classic', 'components_v2')),
  draft_payload_json TEXT NOT NULL,
  draft_sample_vars_json TEXT NOT NULL,
  published_revision_id TEXT,
  published_version INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_by_user_id TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_embed_templates_guild
  ON embed_templates(guild_id, archived_at, updated_at DESC);

CREATE TABLE IF NOT EXISTS embed_template_revisions (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  message_mode TEXT NOT NULL CHECK (message_mode IN ('classic', 'components_v2')),
  payload_json TEXT NOT NULL,
  sample_vars_json TEXT NOT NULL,
  change_note TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE,
  FOREIGN KEY (template_id) REFERENCES embed_templates(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_embed_rev_version
  ON embed_template_revisions(template_id, version);

CREATE INDEX IF NOT EXISTS idx_embed_rev_guild
  ON embed_template_revisions(guild_id, template_id, version DESC);

CREATE TABLE IF NOT EXISTS guild_media_assets (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('logo', 'avatar', 'banner', 'thumbnail', 'attachment', 'branded_card')),
  source_type TEXT NOT NULL CHECK (source_type IN ('external_url', 'uploaded', 'generated_card')),
  external_url TEXT,
  content_type TEXT,
  byte_size INTEGER,
  width INTEGER,
  height INTEGER,
  data_base64 TEXT,
  public_token TEXT,
  card_config_json TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_guild_media_guild
  ON guild_media_assets(guild_id, created_at DESC);

CREATE TABLE IF NOT EXISTS guild_webhooks (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  channel_name TEXT NOT NULL,
  discord_webhook_id TEXT NOT NULL,
  name TEXT NOT NULL,
  avatar_url TEXT,
  managed_by_intendant INTEGER NOT NULL DEFAULT 0 CHECK (managed_by_intendant IN (0, 1)),
  encrypted_token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'revoked', 'invalid')),
  created_by_user_id TEXT NOT NULL,
  verified_at TEXT,
  rotated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_guild_webhooks_discord
  ON guild_webhooks(guild_id, discord_webhook_id);

CREATE INDEX IF NOT EXISTS idx_guild_webhooks_guild
  ON guild_webhooks(guild_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS sender_profiles (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  avatar_url TEXT,
  default_webhook_id TEXT,
  created_by_user_id TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sender_profiles_guild
  ON sender_profiles(guild_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS embed_publications (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  revision_version INTEGER NOT NULL,
  message_mode TEXT NOT NULL CHECK (message_mode IN ('classic', 'components_v2')),
  is_test INTEGER NOT NULL DEFAULT 0 CHECK (is_test IN (0, 1)),
  channel_id TEXT NOT NULL,
  channel_name TEXT NOT NULL,
  thread_id TEXT,
  thread_name TEXT,
  sender_mode TEXT NOT NULL CHECK (sender_mode IN ('bot', 'managed_webhook', 'existing_webhook')),
  webhook_id TEXT,
  sender_profile_id TEXT,
  sender_name_snapshot TEXT NOT NULL,
  sender_avatar_url TEXT,
  allowed_role_ids_json TEXT NOT NULL DEFAULT '[]',
  idempotency_key TEXT,
  status TEXT NOT NULL CHECK (
    status IN ('pending', 'sent', 'edited', 'deleted', 'failed', 'ambiguous', 'rate_limited', 'blocked_permissions')
  ),
  discord_message_id TEXT,
  discord_message_url TEXT,
  error_code TEXT,
  error_message TEXT,
  actionable_hint TEXT,
  rendered_summary TEXT NOT NULL,
  payload_snapshot_json TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_embed_pub_idemp
  ON embed_publications(guild_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_embed_pub_guild
  ON embed_publications(guild_id, created_at DESC);

CREATE TABLE IF NOT EXISTS scheduled_publications (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  channel_name TEXT NOT NULL,
  thread_id TEXT,
  sender_mode TEXT NOT NULL CHECK (sender_mode IN ('bot', 'managed_webhook', 'existing_webhook')),
  webhook_id TEXT,
  sender_profile_id TEXT,
  allowed_role_ids_json TEXT NOT NULL DEFAULT '[]',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  next_run_at TEXT NOT NULL,
  recurrence TEXT NOT NULL DEFAULT 'once' CHECK (recurrence IN ('once', 'daily', 'weekly')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'paused', 'completed', 'failed', 'cancelled')),
  last_run_at TEXT,
  last_publication_id TEXT,
  last_error TEXT,
  actor_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sched_pub_due
  ON scheduled_publications(status, next_run_at);

CREATE INDEX IF NOT EXISTS idx_sched_pub_guild
  ON scheduled_publications(guild_id, created_at DESC);

CREATE TABLE IF NOT EXISTS guild_bot_profiles (
  guild_id TEXT PRIMARY KEY,
  nick TEXT,
  bio TEXT,
  avatar_hash TEXT,
  banner_hash TEXT,
  verified_at TEXT,
  field_outcomes_json TEXT,
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS social_sources (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('twitch', 'youtube', 'rss', 'kick', 'github', 'bluesky')),
  external_id TEXT NOT NULL,
  handle TEXT NOT NULL,
  display_name TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  subscription_id TEXT,
  subscription_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (subscription_status IN ('active', 'pending', 'setup_required', 'degraded', 'revoked', 'disconnected', 'rate_limited')),
  lease_expires_at TEXT,
  last_event_at TEXT,
  last_checked_at TEXT,
  last_error TEXT,
  etag TEXT,
  last_modified TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_social_sources_provider_ext
  ON social_sources(provider, external_id);

CREATE TABLE IF NOT EXISTS social_alert_rules (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('twitch', 'youtube', 'rss', 'kick', 'github', 'bluesky')),
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  event_types_json TEXT NOT NULL DEFAULT '["live","upload","post"]',
  channel_id TEXT NOT NULL,
  channel_name TEXT NOT NULL,
  thread_id TEXT,
  template_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  sender_mode TEXT NOT NULL CHECK (sender_mode IN ('bot', 'managed_webhook', 'existing_webhook')),
  webhook_id TEXT,
  sender_profile_id TEXT,
  sender_name_override TEXT,
  sender_avatar_override TEXT,
  allow_role_mentions_json TEXT NOT NULL DEFAULT '[]',
  author_filter TEXT,
  keyword_filters_json TEXT NOT NULL DEFAULT '[]',
  cooldown_seconds INTEGER NOT NULL DEFAULT 300,
  offline_edit_enabled INTEGER NOT NULL DEFAULT 0 CHECK (offline_edit_enabled IN (0, 1)),
  last_received_at TEXT,
  last_delivered_at TEXT,
  last_live_publication_id TEXT,
  last_error TEXT,
  created_by_user_id TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE,
  FOREIGN KEY (source_id) REFERENCES social_sources(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_social_rules_guild
  ON social_alert_rules(guild_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_social_rules_source
  ON social_alert_rules(source_id, enabled);

CREATE TABLE IF NOT EXISTS social_provider_events (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  occurred_at TEXT NOT NULL,
  normalized_payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (source_id) REFERENCES social_sources(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS social_alert_deliveries (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  publication_id TEXT,
  dedupe_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (
    status IN ('pending', 'sent', 'edited', 'skipped_cooldown', 'skipped_filter', 'paused', 'failed', 'ambiguous', 'blocked_permissions', 'rate_limited')
  ),
  discord_message_id TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES guilds(id) ON DELETE CASCADE,
  FOREIGN KEY (rule_id) REFERENCES social_alert_rules(id) ON DELETE CASCADE,
  FOREIGN KEY (provider_event_id) REFERENCES social_provider_events(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_social_deliveries_guild
  ON social_alert_deliveries(guild_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_social_deliveries_rule
  ON social_alert_deliveries(rule_id, created_at DESC);
