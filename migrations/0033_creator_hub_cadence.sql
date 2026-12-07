-- Existing hubs continue daily unless an operator changes cadence.
ALTER TABLE creator_hub_refresh ADD COLUMN cadence_days INTEGER NOT NULL DEFAULT 1 CHECK (cadence_days IN (1, 3, 7));
