// @vitest-environment node
import {readFile} from 'node:fs/promises';
import {URL as NodeURL} from 'node:url';
import {Miniflare} from 'miniflare';
import {expect,it} from 'vitest';
import {listAnnouncementRolePickerTargets} from '../worker/lib/announcement-role-picker';

it('returns only active, confirmed same-server role publications and the first color-picker page',async()=>{
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response()}}',d1Databases:{DB:'role-picker-targets'}});
  try {
    const db=await mf.getD1Database('DB') as unknown as D1Database;
    await db.prepare('CREATE TABLE guilds (id TEXT PRIMARY KEY)').run();
    for(const migration of ['0025_role_panels.sql','0034_color_roles.sql']){
      const sql=await readFile(new NodeURL('../migrations/'+migration,import.meta.url),'utf8');
      for(const query of sql.replace(/^--.*$/gm,'').split(';').filter(s=>s.trim()))await db.prepare(query).run();
    }
    const server='100000000000000001',foreign='100000000000000002',channelId='100000000000000003',messageId='100000000000000004',colorId='100000000000000005';
    for(const guildId of [server,foreign]) await db.prepare('INSERT INTO guilds (id) VALUES (?)').bind(guildId).run();
    const seedPanel=(guildId:string,id:string,enabled:number,until:number,discordId:string|null,title:string)=>
      db.prepare('INSERT INTO self_serve_role_panels (guild_id,id,channel_id,message_id,revision,settings_json,enabled,publishing_until) VALUES (?,?,?,?,?,?,?,?)')
        .bind(guildId,id,channelId,discordId,'rev',title,enabled,until).run();
    await seedPanel(server,'general',1,0,messageId,'{"title":"General roles"}');
    await seedPanel(foreign,'cross',1,0,messageId,'{"title":"Foreign"}');
    await seedPanel(server,'disabled',0,0,messageId,'{"title":"Disabled"}');
    await seedPanel(server,'pending',1,5000,messageId,'{"title":"Publishing"}');
    await seedPanel(server,'unpublished',1,0,null,'{"title":"Unpublished"}');
    await seedPanel(server,'malformed',1,0,messageId,'{');
    await db.prepare('INSERT INTO color_role_groups (guild_id,id,channel_id,revision,settings_json,style_hash,enabled,updated_by,updated_at) VALUES (?,?,?,?,?,?,1,?,?)')
      .bind(server,'colors',channelId,'rev','{"title":"Name colors"}','hash','author',0).run();
    await db.prepare('INSERT INTO color_role_pages (guild_id,group_id,page_index,message_id,attachment_name,content_hash) VALUES (?,?,?,?,?,?)')
      .bind(server,'colors',0,colorId,'banner.webp','ok').run();
    await db.prepare('INSERT INTO color_role_pages (guild_id,group_id,page_index,message_id,attachment_name,content_hash) VALUES (?,?,?,?,?,?)')
      .bind(server,'colors',1,messageId,'banner2.webp','ok').run();
    expect(await listAnnouncementRolePickerTargets(db,server,2000)).toEqual([
      {title:'General roles',kind:'roles',channelId,messageId},
      {title:'Name colors',kind:'colors',channelId,messageId:colorId},
    ]);
  }finally{await mf.dispose();}
});
