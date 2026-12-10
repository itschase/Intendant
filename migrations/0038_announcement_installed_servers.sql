-- Enroll installed servers with an enabled announcement. Preserve explicit intake settings and do not backfill events.
INSERT INTO community_event_intake (guild_id, enabled)
SELECT DISTINCT g.id, 1 FROM guilds g JOIN announcement_rules r ON r.guild_id = g.id
WHERE g.installed_at IS NOT NULL AND g.last_diagnostic_status <> 'not_installed'
  AND r.enabled = 1 AND r.id = 'announcement-' || r.kind
ON CONFLICT(guild_id) DO NOTHING;
