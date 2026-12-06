ALTER TABLE community_auto_role_receipts ADD COLUMN readback TEXT
  CHECK (readback IS NULL OR readback IN ('present','absent','different_join','unavailable'));
ALTER TABLE community_auto_role_receipts ADD COLUMN readback_at INTEGER;
CREATE INDEX join_role_readback_due ON community_auto_role_receipts(created_at,guild_id)
  WHERE status IN ('claimed','uncertain') AND readback_at IS NULL;
