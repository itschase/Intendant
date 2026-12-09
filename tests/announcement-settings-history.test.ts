// @vitest-environment node
import { readdir, readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { Miniflare } from 'miniflare';
import { expect, it, vi } from 'vitest';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { defaultAnnouncementMessage } from '../shared/announcement-message';
import { bannerInlineTemplateId } from '../shared/announcement-design';
import { handleAnnouncements } from '../worker/routes/announcements';
import type { Env } from '../worker/types';

const guild='100000000000000001', alternate='100000000000000009', owner='200000000000000001';
const channel='300000000000000001', otherChannel='300000000000000002';
const mocks=vi.hoisted(()=>({session:vi.fn(),authorize:vi.fn()}));
vi.mock('../worker/routes/auth',()=>({resolveAuthenticatedSession:mocks.session}));
vi.mock('../worker/routes/guilds',()=>({authorizeGuildLive:mocks.authorize}));
vi.mock('../worker/lib/http',async original=>({...await original<typeof import('../worker/lib/http')>(),
  verifySameOrigin:()=>true,verifyCsrfHeader:async()=>true}));
vi.mock('../worker/lib/discord-api',async original=>({...await original<typeof import('../worker/lib/discord-api')>(),
  fetchDiscordGuildLiveContext:async()=>({guild:{id:guild,owner_id:owner,name:'Fixture server'},botMember:{},
    channels:[{id:channel,type:0},{id:otherChannel,type:0}]}),
  computeBotChannelCapabilities:()=>({canSend:true,canEmbed:true,canAttach:true})}));

it('captures full versions on save, reads without mutation, and keeps only ten per event',async()=>{
  const mf=new Miniflare({modules:true,script:'export default { fetch(){return new Response();} }',
    d1Databases:{DB:'announcement-version-test'}});
  try {
    const db=await mf.getD1Database('DB') as unknown as D1Database;
    const env={DB:db} as Env;
    const dir=new URL('../migrations/',import.meta.url);
    const files=(await readdir(dir)).filter(name=>name.endsWith('.sql')).sort();
    const apply=async(name:string)=>{
      const sql=await readFile(new URL(name,dir),'utf8');
      await db.batch(sql.replace(/^--.*$/gm,'').split(';').filter(s=>s.trim()).map(s=>db.prepare(s)));
    };
    for(const name of files.filter(name=>Number(name.slice(0,4))<37))await apply(name);
    const date='2026-12-09T00:00:00.000Z',template=bannerInlineTemplateId(guild), oldMessage=defaultAnnouncementMessage('join');
    oldMessage.draft.content='Unrecorded settings before rollout';
    await db.batch([
      db.prepare('INSERT INTO guilds(id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guild,'Fixture server',date,date),
      db.prepare(`INSERT INTO embed_templates (id,guild_id,name,draft_payload_json,draft_sample_vars_json,created_by_user_id,updated_by_user_id,created_at,updated_at)
        VALUES (?,?,?,'{}','{}',?,?,?,?)`).bind(template,guild,'Fixture',owner,owner,date,date),
      db.prepare(`INSERT INTO embed_template_revisions(id,guild_id,template_id,version,message_mode,payload_json,sample_vars_json,created_by_user_id,created_at)
        VALUES ('legacy',?,?,1,'classic',?,?,?,?)`).bind(guild,template,JSON.stringify(oldMessage.draft),'{"__announcementMode":"plain"}',owner,date),
      db.prepare(`INSERT INTO announcement_rules(guild_id,id,name,kind,enabled,wait_for_screening,channel_id,template_id,revision_id,published_by,published_at)
        VALUES (?,'announcement-join','Welcome','join',1,1,?,?,'legacy',?,1)`).bind(guild,channel,template,owner),
    ]);
    const current=()=>db.prepare("SELECT * FROM announcement_rules WHERE guild_id=? AND id='announcement-join'").bind(guild).first();
    mocks.session.mockResolvedValue({session:{user_id:owner}});
    mocks.authorize.mockResolvedValue({ok:true,guild:{owner:true,name:'Fixture server'}});
    const discord=vi.fn<typeof fetch>();
    const request=(method='GET',query='?settingsHistory=join',body?:unknown,id=guild)=>
      handleAnnouncements(new Request('https://intendant.test/api/guilds/'+id+'/announcements'+query,{
        method,body:body===undefined?undefined:JSON.stringify(body),
      }),env,id,discord);
    const save=(content:string, overrides:Record<string,unknown>={})=>{
      const message=defaultAnnouncementMessage('join');message.draft.content=content;
      return request('PATCH','',{id:'announcement-join',kind:'join',name:'Welcome',enabled:true,
        waitForScreening:false,dmEnabled:true,channelId:otherChannel,message,artwork:null,
        disabledArtwork:{...defaultAnnouncementArtwork,width:960},...overrides});
    };
    expect((await request()).status).toBe(503);
    expect((await save('Saved during rollout')).status).toBe(200);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM embed_template_revisions').first()).toEqual({count:2});
    const before=await current();
    await apply('0037_announcement_settings_history.sql');
    expect(await current()).toEqual(before);
    expect(await (await request()).json()).toEqual({versions:[]});
    expect((await save('Version one')).status).toBe(200);
    const first=(await (await request()).json() as {versions:{version:number}[]}).versions[0].version;
    expect((await save('Version two',{enabled:false,waitForScreening:true,dmEnabled:false,channelId:channel})).status).toBe(200);
    const live=await current();
    expect(await (await request('GET','?settingsHistory=join&version='+first)).json()).toMatchObject({
      settings:{enabled:true,waitForScreening:false,dmEnabled:true,channelId:otherChannel,
        message:{draft:{content:'Version one'}},artwork:null,disabledArtwork:{width:960}},
    });
    expect(await current()).toEqual(live);
    expect((await request('GET','?settingsHistory=leave&version='+first)).status).toBe(404);
    expect((await request('GET','?settingsHistory=join&version='+first,undefined,alternate)).status).toBe(404);
    mocks.authorize.mockResolvedValueOnce({ok:true,guild:{owner:false}});
    expect((await request()).status).toBe(403);
    expect((await request('GET','?settingsHistory=join&version=1.5')).status).toBe(400);
    for(let i=0;i<10;i++)expect((await save('New version '+i)).status).toBe(200);
    const rows=await (await request()).json() as {versions:unknown[]};
    expect(rows.versions).toHaveLength(10);
    expect((await request('GET','?settingsHistory=join&version='+first)).status).toBe(404);
    const after=await current();
    await db.prepare("CREATE TRIGGER reject_history BEFORE INSERT ON announcement_settings_history BEGIN SELECT RAISE(ABORT,'fixture rejects history'); END").run();
    await expect(save('Must not be published')).rejects.toThrow(/fixture rejects history/);
    expect(await current()).toEqual(after);
    expect(discord).not.toHaveBeenCalled();
  }finally{await mf.dispose();}
},30000);
