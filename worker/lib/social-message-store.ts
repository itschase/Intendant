import { buildSocialAlertDraft, socialAlertPreviewVars, withYouTubeAlertThumbnail } from '../../shared/social-alert-message';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import type { EmbedMessageDraft, EmbedMessageMode, SocialAlertMessage, SocialProviderId, TemplateSampleVariables } from '../../shared/types';

export function prepareSocialAlertMessage(message: SocialAlertMessage, provider: SocialProviderId) {
  const draft = buildSocialAlertDraft(message);
  const vars = socialAlertPreviewVars(provider);
  const previewDraft = provider === 'youtube' && vars['media.thumbnail_url']
    ? withYouTubeAlertThumbnail(draft, vars['media.thumbnail_url'], vars['event.title']) : draft;
  const validation = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: previewDraft, variables: vars });
  return { draft, vars, error: validation.valid ? null : validation.errors.map((e) => e.message).join(' ') };
}

// Rule-owned snapshots share the publisher and delivery history, not the manual template library.
export async function saveSocialMessageSnapshot(db: D1Database, p: {
  guildId: string; ruleId: string; draft: EmbedMessageDraft; vars: TemplateSampleVariables;
  mode: EmbedMessageMode; actorId: string; now: string;
}) {
  const templateId = 'alert_tpl_' + p.ruleId;
  const revisionId = 'alert_rev_' + crypto.randomUUID();
  const payload = JSON.stringify(p.draft);
  const vars = JSON.stringify(p.vars);
  await db.batch([
    db.prepare(`INSERT INTO embed_templates (
       id, guild_id, name, category, message_mode, draft_payload_json, draft_sample_vars_json,
       published_version, created_by_user_id, updated_by_user_id, created_at, updated_at
     ) VALUES (?, ?, 'Alert message', 'creator_activity', ?, ?, ?, 0, ?, ?, ?, ?)
     ON CONFLICT(id) DO NOTHING`)
      .bind(templateId, p.guildId, p.mode, payload, vars, p.actorId, p.actorId, p.now, p.now),
    db.prepare(`INSERT INTO embed_template_revisions (
       id, guild_id, template_id, version, message_mode, payload_json, sample_vars_json,
       created_by_user_id, created_at
     ) SELECT ?, guild_id, id, published_version + 1, ?, ?, ?, ?, ?
       FROM embed_templates WHERE id = ? AND guild_id = ?`)
      .bind(revisionId, p.mode, payload, vars, p.actorId, p.now, templateId, p.guildId),
    db.prepare(`UPDATE embed_templates SET published_revision_id = ?, published_version = published_version + 1,
       message_mode = ?, draft_payload_json = ?, draft_sample_vars_json = ?, updated_by_user_id = ?, updated_at = ?
       WHERE id = ? AND guild_id = ?`)
      .bind(revisionId, p.mode, payload, vars, p.actorId, p.now, templateId, p.guildId),
  ]);
  return { templateId, revisionId };
}
