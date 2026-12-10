-- Bounded, resumable readback. Progress is server-owned and serialized;
-- stopping the browser never skips checks or advances the live pointer.
CREATE TABLE site_release_verification (
  release_id TEXT PRIMARY KEY REFERENCES site_releases(id),
  contract_json TEXT NOT NULL,
  next_probe INTEGER NOT NULL DEFAULT 0,
  active_request_token TEXT,
  updated_at TEXT NOT NULL
);
