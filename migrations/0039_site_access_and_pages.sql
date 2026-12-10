-- Additive schema for Intendant site-level access control, application review workflow,
-- bot-installed inventory snapshots, visual PageDocument/SiteDocument authoring, and static releases.

CREATE TABLE IF NOT EXISTS site_access_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  gate_enabled INTEGER NOT NULL DEFAULT 0 CHECK (gate_enabled IN (0, 1)),
  reapply_cooldown_hours INTEGER NOT NULL DEFAULT 24 CHECK (reapply_cooldown_hours >= 0 AND reapply_cooldown_hours <= 720),
  public_primary_origin TEXT,
  public_fallback_origin TEXT,
  owner_profile_json TEXT NOT NULL DEFAULT '{}',
  cutover_enabled_at TEXT,
  cutover_by_user_id TEXT,
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_access_applications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'revoked')),
  revision INTEGER NOT NULL DEFAULT 1,
  username TEXT NOT NULL,
  global_name TEXT,
  avatar_hash TEXT,
  purpose TEXT NOT NULL,
  selected_guild_id TEXT,
  selected_guild_name TEXT,
  notes TEXT,
  answers_json TEXT NOT NULL DEFAULT '{}',
  guild_snapshot_json TEXT NOT NULL DEFAULT '[]',
  guild_snapshot_partial INTEGER NOT NULL DEFAULT 0,
  guild_snapshot_at TEXT,
  snapshot_redacted_at TEXT,
  internal_note TEXT,
  public_reason TEXT,
  can_reapply INTEGER NOT NULL DEFAULT 0 CHECK (can_reapply IN (0, 1)),
  cooldown_until TEXT,
  decided_by_user_id TEXT,
  decided_source TEXT CHECK (decided_source IN ('web', 'discord', 'system') OR decided_source IS NULL),
  decided_at TEXT,
  submitted_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_site_app_one_pending
  ON site_access_applications(user_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_site_app_status_submitted
  ON site_access_applications(status, submitted_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_site_app_user_created
  ON site_access_applications(user_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS site_access_grants (
  user_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('approved', 'revoked')),
  source TEXT NOT NULL CHECK (source IN ('application', 'manual_id')),
  application_id TEXT,
  username TEXT,
  global_name TEXT,
  avatar_hash TEXT,
  internal_note TEXT,
  public_reason TEXT,
  granted_by_user_id TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  revoked_by_user_id TEXT,
  revoked_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_site_grants_status_updated
  ON site_access_grants(status, updated_at DESC, user_id);

CREATE TABLE IF NOT EXISTS site_access_events (
  id TEXT PRIMARY KEY,
  application_id TEXT,
  target_user_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_source TEXT NOT NULL CHECK (actor_source IN ('web', 'discord', 'system')),
  action TEXT NOT NULL,
  prior_status TEXT,
  new_status TEXT NOT NULL,
  internal_note TEXT,
  public_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_site_events_app_created
  ON site_access_events(application_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_site_events_target_created
  ON site_access_events(target_user_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS site_access_notification_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  guild_id TEXT,
  guild_name TEXT,
  channel_id TEXT,
  channel_name TEXT,
  privacy_verified INTEGER NOT NULL DEFAULT 0 CHECK (privacy_verified IN (0, 1)),
  privacy_acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (privacy_acknowledged IN (0, 1)),
  privacy_note TEXT,
  template_json TEXT NOT NULL DEFAULT '{}',
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_access_notification_deliveries (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  discord_message_id TEXT,
  discord_message_url TEXT,
  is_synthetic_test INTEGER NOT NULL DEFAULT 0 CHECK (is_synthetic_test IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'ambiguous', 'failed', 'blocked_permissions', 'deleted')),
  synced_status TEXT,
  error_message TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_site_notif_app_live
  ON site_access_notification_deliveries(application_id)
  WHERE is_synthetic_test = 0;

CREATE INDEX IF NOT EXISTS idx_site_notif_status_updated
  ON site_access_notification_deliveries(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS site_documents (
  id TEXT PRIMARY KEY DEFAULT 'default',
  draft_config_json TEXT NOT NULL,
  draft_revision INTEGER NOT NULL DEFAULT 1,
  live_release_id TEXT,
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_pages (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'unpublished', 'archived')),
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  system_key TEXT UNIQUE,
  draft_doc_json TEXT NOT NULL,
  draft_revision INTEGER NOT NULL DEFAULT 1,
  published_revision_id TEXT,
  last_editor_user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_site_pages_status_slug
  ON site_pages(status, slug);

CREATE TABLE IF NOT EXISTS site_page_revisions (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES site_pages(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL,
  doc_json TEXT NOT NULL,
  summary TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(page_id, revision_number)
);

CREATE INDEX IF NOT EXISTS idx_site_page_revs_page_num
  ON site_page_revisions(page_id, revision_number DESC);

CREATE TABLE IF NOT EXISTS site_redirects (
  from_path TEXT PRIMARY KEY,
  to_path TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 301 CHECK (status_code IN (301, 302)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_media_assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  sha256 TEXT NOT NULL,
  alt_default TEXT NOT NULL DEFAULT '',
  decorative INTEGER NOT NULL DEFAULT 0 CHECK (decorative IN (0, 1)),
  data_base64 TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_site_media_created
  ON site_media_assets(created_at DESC, id);

CREATE TABLE IF NOT EXISTS site_releases (
  id TEXT PRIMARY KEY,
  revision_tag TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('prepared', 'publishing', 'live', 'partial', 'failed', 'rolled_back')),
  parent_release_id TEXT,
  idempotency_key TEXT UNIQUE,
  manifest_json TEXT NOT NULL,
  bundle_snapshot_json TEXT NOT NULL,
  target_receipts_json TEXT NOT NULL DEFAULT '[]',
  error_message TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  published_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_site_releases_status_created
  ON site_releases(status, created_at DESC, id DESC);
