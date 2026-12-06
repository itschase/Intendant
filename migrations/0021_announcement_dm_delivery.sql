ALTER TABLE announcement_rules
  ADD COLUMN dm_enabled INTEGER NOT NULL DEFAULT 0 CHECK (dm_enabled IN (0, 1));
