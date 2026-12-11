ALTER TABLE network_event_log_settings
  ADD COLUMN coalesced_count INTEGER NOT NULL DEFAULT 0 CHECK (coalesced_count BETWEEN 0 AND 9999);
