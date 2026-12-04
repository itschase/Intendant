-- Track timestamp of last deterministic check separately from failed/unavailable attempts
ALTER TABLE guilds ADD COLUMN last_successful_diagnostic_at TEXT;
