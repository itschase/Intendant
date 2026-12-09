import { bannerInlineTemplateId, defaultBannerRuleId, type BannerEvent } from '../../shared/announcement-design';
import { parseAnnouncementArtwork } from '../../shared/announcement-artwork';
import { announcementMessageFromRevision, parseAnnouncementMessage } from '../../shared/announcement-message';
import type { EmbedMessageMode } from '../../shared/types';

export const announcementSettingsHistoryLimit = 10;

export function settingsHistoryNotInstalled(error:unknown) {
  const pattern=/\bno such table:\s*(?:main\.)?announcement_settings_history\b/i;
  return error instanceof Error && (pattern.test(error.message) ||
    (error.cause instanceof Error && pattern.test(error.cause.message)));
}

export async function writeAnnouncementSettings(db:D1Database,statements:D1PreparedStatement[],save?:{
  guildId:string;ruleId:string;at:number;revisionId?:string;
}) {
  if(!save)return db.batch(statements);
  try {
    return await db.batch([...statements,...recordAnnouncementSettings(db,save.guildId,save.ruleId,save.at,save.revisionId)]);
  } catch(error) {
    if(!settingsHistoryNotInstalled(error))throw error;
    // D1 rolls back the entire failed batch. Only retry the old statements for the exact known rollout gap.
    return db.batch(statements);
  }
}

function recordAnnouncementSettings(db:D1Database,guildId:string,ruleId:string,at:number,revisionId:string|null=null) {
  return [
    db.prepare(`INSERT INTO announcement_settings_history
      (guild_id,rule_id,recorded_at,enabled,wait_for_screening,dm_enabled,channel_id,template_id,revision_id,artwork_json)
      SELECT guild_id,id,?,enabled,wait_for_screening,dm_enabled,channel_id,template_id,revision_id,artwork_json
      FROM announcement_rules WHERE guild_id=? AND id=? AND (? IS NULL OR revision_id=?)`)
      .bind(at,guildId,ruleId,revisionId,revisionId),
    db.prepare(`DELETE FROM announcement_settings_history WHERE guild_id=? AND rule_id=? AND version < (
      SELECT version FROM announcement_settings_history WHERE guild_id=? AND rule_id=?
      ORDER BY version DESC LIMIT 1 OFFSET ${announcementSettingsHistoryLimit-1})`)
      .bind(guildId,ruleId,guildId,ruleId),
  ];
}

export async function listAnnouncementSettingsHistory(db:D1Database,guildId:string,kind:BannerEvent) {
  const {results}=await db.prepare(`SELECT version,recorded_at,enabled,channel_id FROM announcement_settings_history
    WHERE guild_id=? AND rule_id=? ORDER BY version DESC LIMIT ${announcementSettingsHistoryLimit}`)
    .bind(guildId,defaultBannerRuleId(kind)).all<{version:number;recorded_at:number;enabled:number;channel_id:string}>();
  return results;
}

export async function readAnnouncementSettingVersion(db:D1Database,guildId:string,kind:BannerEvent,version:number) {
  const row=await db.prepare(`SELECT h.enabled,h.wait_for_screening,h.dm_enabled,h.channel_id,h.artwork_json,
    h.template_id,v.message_mode,v.payload_json,v.sample_vars_json FROM announcement_settings_history h
    JOIN embed_template_revisions v ON v.id=h.revision_id AND v.guild_id=h.guild_id AND v.template_id=h.template_id
    WHERE h.guild_id=? AND h.rule_id=? AND h.version=?`)
    .bind(guildId,defaultBannerRuleId(kind),version).first<{enabled:number;wait_for_screening:number;dm_enabled:number;channel_id:string;
      artwork_json:string|null;template_id:string;message_mode:EmbedMessageMode;payload_json:string;sample_vars_json:string}>();
  if(!row)return null;
  try{
    const metadata=JSON.parse(row.sample_vars_json);
    const payload:unknown=JSON.parse(row.payload_json);
    const inline=row.template_id===bannerInlineTemplateId(guildId);
    const message=inline && metadata?.__announcementMode
      ? parseAnnouncementMessage({mode:metadata.__announcementMode,draft:payload})
      : announcementMessageFromRevision(row.message_mode,payload);
    if(!message)return null;
    const artwork=row.artwork_json ? parseAnnouncementArtwork(JSON.parse(row.artwork_json)) : null;
    if(row.artwork_json&&!artwork)return null;
    const disabledArtwork=inline&&!artwork ? parseAnnouncementArtwork(metadata?.__disabledArtwork) : null;
    return {enabled:Boolean(row.enabled),waitForScreening:Boolean(row.wait_for_screening),dmEnabled:Boolean(row.dm_enabled),
      channelId:row.channel_id,message,artwork,disabledArtwork};
  }catch{return null;}
}
