-- Additive: serialize verified release activation without changing authoring data.
-- A stalled claim is deliberately not expired automatically: reconcile target
-- manifests before clearing it, so a late verifier cannot replace a newer release.
ALTER TABLE site_documents ADD COLUMN promotion_release_id TEXT;
