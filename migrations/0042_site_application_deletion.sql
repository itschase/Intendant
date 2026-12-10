CREATE TABLE IF NOT EXISTS site_access_application_deletion_claims (
  application_id TEXT PRIMARY KEY REFERENCES site_access_applications(id) ON DELETE CASCADE,
  claim_token TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_access_revoked_reapply (
  user_id TEXT PRIMARY KEY,
  revoked_at TEXT NOT NULL,
  can_reapply INTEGER NOT NULL CHECK (can_reapply IN (0, 1)),
  cooldown_until TEXT
);
