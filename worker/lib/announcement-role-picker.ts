import type { AnnouncementRolePickerTarget } from '../../shared/announcement-role-picker';
import { isValidSnowflake } from './http';

/** Read just publication references for this guild. The quotas are 25 Role Panels and 10 Color Roles. */
export async function listAnnouncementRolePickerTargets(db:D1Database,guildId:string,now=Date.now()) {
  const result=await db.prepare(`WITH role_panels AS (
    SELECT 'roles' AS kind, channel_id, message_id, settings_json
    FROM self_serve_role_panels
    WHERE guild_id=? AND enabled=1 AND publishing_until<=? AND message_id IS NOT NULL
    ORDER BY id LIMIT 25
  ), color_panels AS (
    SELECT 'colors' AS kind, g.channel_id, p.message_id, g.settings_json
    FROM color_role_groups g JOIN color_role_pages p
      ON p.guild_id=g.guild_id AND p.group_id=g.id AND p.page_index=0
    WHERE g.guild_id=? AND g.enabled=1 AND g.publishing_until<=? AND p.message_id IS NOT NULL
    ORDER BY g.id LIMIT 10
  )
  SELECT kind,channel_id,message_id,CASE WHEN json_valid(settings_json) THEN json_extract(settings_json,'$.title') END AS title
  FROM role_panels
  UNION ALL
  SELECT kind,channel_id,message_id,CASE WHEN json_valid(settings_json) THEN json_extract(settings_json,'$.title') END AS title
  FROM color_panels`).bind(guildId,now,guildId,now).all<{
    kind:AnnouncementRolePickerTarget['kind'];channel_id:string;message_id:string;title:unknown;
  }>();
  return result.results.flatMap((row):AnnouncementRolePickerTarget[]=>{
    if (!isValidSnowflake(row.channel_id)||!isValidSnowflake(row.message_id)||typeof row.title!=='string'||!row.title.trim()) return [];
    return [{kind:row.kind,channelId:row.channel_id,messageId:row.message_id,title:row.title.trim().slice(0,100)}];
  }).sort((a,b)=>a.title.localeCompare(b.title));
}
