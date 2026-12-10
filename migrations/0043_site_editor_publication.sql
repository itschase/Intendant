-- Journal one isolated static promotion per prepared release.
CREATE TABLE site_editor_publication (
  release_id TEXT PRIMARY KEY REFERENCES site_releases(id),
  journal_json TEXT NOT NULL,
  request_token TEXT,
  updated_at TEXT NOT NULL
);
