-- Copy existing pinned messages into rule-owned snapshots without changing delivery behavior.
INSERT INTO embed_templates (
  id, guild_id, name, category, message_mode, draft_payload_json, draft_sample_vars_json,
  published_revision_id, published_version, created_by_user_id, updated_by_user_id, created_at, updated_at
)
SELECT 'alert_tpl_' || r.id, r.guild_id, 'Alert message', 'creator_activity', v.message_mode,
       v.payload_json, v.sample_vars_json, 'alert_migrated_' || r.id, v.version,
       r.created_by_user_id, r.updated_by_user_id, r.created_at, r.updated_at
FROM social_alert_rules r
JOIN embed_template_revisions v ON v.id = r.revision_id AND v.guild_id = r.guild_id
  AND v.template_id = r.template_id
WHERE r.template_id NOT GLOB 'alert_tpl_*'
ON CONFLICT(id) DO NOTHING;

INSERT INTO embed_template_revisions (
  id, guild_id, template_id, version, message_mode, payload_json,
  sample_vars_json, change_note, created_by_user_id, created_at
)
SELECT published_revision_id, guild_id, id, published_version, message_mode,
       draft_payload_json, draft_sample_vars_json, 'Copied existing pinned alert message',
       created_by_user_id, created_at
FROM embed_templates
WHERE id GLOB 'alert_tpl_*' AND published_revision_id GLOB 'alert_migrated_*'
ON CONFLICT(id) DO NOTHING;

UPDATE social_alert_rules AS r
SET template_id = 'alert_tpl_' || r.id, revision_id = 'alert_migrated_' || r.id
WHERE r.template_id NOT GLOB 'alert_tpl_*'
  AND EXISTS (
    SELECT 1 FROM embed_template_revisions
    WHERE id = 'alert_migrated_' || r.id AND guild_id = r.guild_id
      AND template_id = 'alert_tpl_' || r.id
  );
