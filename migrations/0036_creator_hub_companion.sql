-- Track the optional second Creator Hub Discord post independently of the primary.
ALTER TABLE creator_hub_refresh ADD COLUMN companion_publication_id TEXT;
ALTER TABLE creator_hub_refresh ADD COLUMN companion_publication_snapshot TEXT;
ALTER TABLE creator_hub_refresh ADD COLUMN retiring_companion_publication_id TEXT;
ALTER TABLE creator_hub_refresh ADD COLUMN companion_activation_pending INTEGER NOT NULL DEFAULT 0 CHECK (companion_activation_pending IN (0, 1));
