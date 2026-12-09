-- Retain the previous receipt until a confirmed Discord removal. No additional scheduled work.
ALTER TABLE creator_hub_refresh ADD COLUMN retiring_publication_id TEXT;
