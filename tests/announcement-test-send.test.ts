// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { announcementTestArtworkMime, packAnnouncementTestArtwork } from '../shared/announcement-test-artwork';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { defaultAnnouncementMessage } from '../shared/announcement-message';
import { handleAnnouncements } from '../worker/routes/announcements';
import type { Env } from '../worker/types';

const guild='100000000000000001', owner='200000000000000001', other='200000000000000002';
const regular='300000000000000001', privateChannel='300000000000000002', foreign='300000000000000003';
const messageId='400000000000000001';
const mocks=vi.hoisted(()=>({session:vi.fn(),authorize:vi.fn(),context:vi.fn(),access:vi.fn(),csrf:vi.fn(),origin:vi.fn()}));
vi.mock('../worker/routes/auth',()=>({resolveAuthenticatedSession:mocks.session}));
vi.mock('../worker/lib/embeds-store',async original=>({...await original<typeof import('../worker/lib/embeds-store')>(),listGuildMediaAssets:async()=>[]}));
vi.mock('../worker/routes/guilds',()=>({authorizeGuildLive:mocks.authorize}));
vi.mock('../worker/lib/http',async original=>({...await original<typeof import('../worker/lib/http')>(),verifySameOrigin:mocks.origin,verifyCsrfHeader:mocks.csrf}));
vi.mock('../worker/lib/discord-api',async original=>({...await original<typeof import('../worker/lib/discord-api')>(),
  fetchDiscordGuildLiveContext:mocks.context,computeBotChannelCapabilities:mocks.access}));
const prepare=vi.fn(), batch=vi.fn();
const env={DB:{prepare,batch},DISCORD_BOT_TOKEN:'fixture-token-only-not-real',SESSION_SECRET:'unit-test-announcement-signer-secret'} as unknown as Env;
const post=vi.fn<typeof fetch>();
function send(input:Record<string,unknown>={}) {
  return handleAnnouncements(new Request('https://intendant.test/api/guilds/'+guild+'/announcements',{
    method:'POST',body:JSON.stringify({testSend:true,kind:'join',testChannelId:regular,
      nonce:'abcdef123456abcdef123456',message:defaultAnnouncementMessage('join'),...input}),
  }),env,guild,post);
}
beforeEach(()=>{
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({session:{user_id:owner,username:'example',global_name:'Example operator'}});
  mocks.authorize.mockResolvedValue({ok:true,guild:{id:guild,owner:true,name:'Fixture server'}});
  mocks.origin.mockReturnValue(true);mocks.csrf.mockResolvedValue(true);
  mocks.context.mockResolvedValue({guild:{id:guild,owner_id:owner,name:'Fixture server'},botMember:{},
    channels:[{id:regular,type:0,permission_overwrites:[]},{id:privateChannel,type:0,
      permission_overwrites:[{id:guild,type:0,allow:'0',deny:'1024'}]}]});
  mocks.access.mockReturnValue({canSend:true,canEmbed:true,canAttach:true});
  post.mockImplementation(async (input,init)=>{
    if(init?.method==='DELETE')return new Response(null,{status:204});
    const parts=new URL(String(input)).pathname.split('/');
    return Response.json({id:messageId,channel_id:parts.at(init?.method==='PATCH'?-3:-2)});
  });
});
describe('operator announcement test sends',()=>{
  it.each(['join','leave','boost','ban'] as const)('sends the unsaved %s draft once to an independent scoped channel without pings or writes',async(kind)=>{
    const msg=defaultAnnouncementMessage(kind);
    msg.draft.content='Draft {member.name} @everyone';
    const response=await send({kind,testChannelId:privateChannel,message:msg});
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({messageUrl:'https://discord.com/channels/'+guild+'/'+privateChannel+'/'+messageId,
      testReceipt:{token:expect.any(String),expiresAt:expect.any(Number)}});
    expect(post).toHaveBeenCalledOnce();
    const [url,init]=post.mock.calls[0];
    expect(String(url)).toContain('/channels/'+privateChannel+'/messages');
    expect(JSON.parse(String(init?.body))).toMatchObject({content:expect.stringMatching(/^🧪 Test announcement.*\n\nDraft Example operator/s),
      allowed_mentions:{parse:[],roles:[]},nonce:expect.stringMatching(/^t[a-f0-9]{24}$/),enforce_nonce:true});
    expect(prepare).not.toHaveBeenCalled();expect(batch).not.toHaveBeenCalled();
  });
  it('lists voice and forum links separately from announcement posting destinations',async()=>{
    const forum='300000000000000004', voice='300000000000000005', category='300000000000000006';
    mocks.context.mockResolvedValueOnce({guild:{id:guild,owner_id:owner,name:'Fixture server',roles:[{id:guild,permissions:'0'}]},botMember:{},
      channels:[{id:regular,type:0,name:'welcome',permission_overwrites:[{id:guild,type:0,allow:'1024',deny:'0'}]},{id:forum,type:15,name:'questions',permission_overwrites:[]},{id:voice,type:2,name:'lounge'},{id:category,type:4,name:'section'}]});
    const reply=await handleAnnouncements(new Request('https://intendant.test/api/guilds/'+guild+'/announcements?resources=1'),env,guild,post);
    const body=await reply.json() as {availableChannels:{id:string}[];linkChannels:{id:string}[]};
    expect(body.availableChannels.map(row=>row.id)).toEqual([regular]);
    expect(body.linkChannels).toEqual([{id:voice,name:'lounge'},{id:forum,name:'questions',detail:'Needs a role',defaultMemberRestricted:true},{id:regular,name:'welcome'}]);
    expect(post).not.toHaveBeenCalled();
  });
  it('renders the same V2 components and prepends a test marker',async()=>{
    const message={...defaultAnnouncementMessage('boost'),mode:'components_v2'};
    message.draft.componentsV2=[{id:'row',type:'action_row',buttons:[{id:'btn',url:'https://example.com/',label:'Visit'}]}];
    expect((await send({kind:'boost',message})).status).toBe(200);
    expect(JSON.parse(String(post.mock.calls[0][1]?.body))).toMatchObject({flags:32768,components:[
      {type:10,content:expect.stringContaining('Test announcement')},{type:1,components:[{type:2,style:5,label:'Visit'}]},
    ]});
  });
  it('rejects a test label overflow before loading or rendering artwork',async()=>{
    const message=defaultAnnouncementMessage('join');
    message.draft.content='x'.repeat(2000);
    const artwork={...defaultAnnouncementArtwork,backgroundImage:{assetId:'missing-asset'}};
    const response=await send({message,artwork});
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({code:'TEST_LABEL_TOO_LARGE'});
    expect(prepare).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
  it('supports a Classic embed without changing the configured channel',async()=>{
    const message={...defaultAnnouncementMessage('leave'),mode:'classic'};
    message.draft.embeds=[{id:'bye',title:'Goodbye {member.name}',fields:[]}];
    expect((await send({kind:'leave',message})).status).toBe(200);
    expect(JSON.parse(String(post.mock.calls[0][1]?.body))).toMatchObject({
      content:expect.stringContaining('Test announcement'),embeds:[{title:'Goodbye Example operator'}],
    });
  });
  it('posts a fresh draft in the same channel, then removes the old test after confirmation',async()=>{
    const original=await (await send()).json() as {testReceipt:{token:string}};
    const testReceipt=original.testReceipt.token;
    const updated={...defaultAnnouncementMessage('join'),mode:'components_v2'};
    updated.draft.componentsV2=[{id:'text',type:'text_display',content:'New draft'}];
    const replacement='400000000000000009';
    post.mockResolvedValueOnce(Response.json({id:replacement,channel_id:regular}));
    const response=await send({testAction:'replace',testReceipt,message:updated});
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({messageUrl:expect.stringContaining(replacement)});
    const [postUrl,postInit]=post.mock.calls[1];
    expect(String(postUrl)).toMatch(/\/messages$/);
    expect(postInit?.method).toBe('POST');
    expect(JSON.parse(String(postInit?.body))).toMatchObject({flags:32768,enforce_nonce:true,allowed_mentions:{parse:[],roles:[]}});
    expect(JSON.parse(String(postInit?.body)).nonce).not.toBe(JSON.parse(String(post.mock.calls[0][1]?.body)).nonce);
    expect(String(post.mock.calls[2][0]).endsWith('/messages/'+messageId)).toBe(true);
    expect(post.mock.calls[2][1]?.method).toBe('DELETE');
    expect(prepare).not.toHaveBeenCalled();expect(batch).not.toHaveBeenCalled();
  });
  it('keeps the previous post when sending a replacement fails or is unconfirmed',async()=>{
    const original=await (await send()).json() as {testReceipt:{token:string}};
    post.mockResolvedValueOnce(Response.json({code:50013},{status:403}));
    const response=await send({testAction:'replace',testReceipt:original.testReceipt.token});
    expect(response.ok).toBe(false);
    expect(post.mock.calls.map(([,init])=>init?.method)).toEqual(['POST','POST']);
  });
  it('returns the previous message link when a fresh replacement posts but cleanup fails',async()=>{
    const original=await (await send()).json() as {testReceipt:{token:string}};
    post.mockResolvedValueOnce(Response.json({id:'400000000000000009',channel_id:regular}));
    post.mockResolvedValueOnce(Response.json({code:50013},{status:403}));
    const response=await send({testAction:'replace',testReceipt:original.testReceipt.token});
    expect(await response.json()).toMatchObject({previousMessageUrl:expect.stringContaining(messageId)});
  });
  it('refuses forged, cross-owner, cross-event, expired, and cross-channel mutations',async()=>{
    const result=await (await send()).json() as {testReceipt:{token:string;expiresAt:number}};
    const testReceipt=result.testReceipt.token;
    expect((await send({testAction:'delete',testReceipt:testReceipt+'0'})).status).toBe(400);
    mocks.session.mockResolvedValueOnce({session:{user_id:other}});
    expect((await send({testAction:'delete',testReceipt})).status).toBe(400);
    expect((await send({testAction:'delete',testReceipt,kind:'leave'})).status).toBe(400);
    expect((await send({testAction:'replace',testReceipt,testChannelId:privateChannel})).status).toBe(400);
    const at=vi.spyOn(Date,'now').mockReturnValue(result.testReceipt.expiresAt+1);
    try {expect((await send({testAction:'delete',testReceipt})).status).toBe(400);}finally{at.mockRestore();}
    expect(post).toHaveBeenCalledOnce();
  });
  it('preflights Classic banner embeds before image rendering',async()=>{
    mocks.access.mockReturnValue({canSend:true,canAttach:true,canEmbed:false});
    const response=await send({artwork:{...defaultAnnouncementArtwork,placement:'embed'}});
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({code:'TEST_DESTINATION_DENIED',error:expect.stringContaining('Embed Links')});
    expect(prepare).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
  it('sends real lossless WebP using Discord multipart and returns a receipt',async()=>{
    const message={...defaultAnnouncementMessage('join'),mode:'components_v2'};
    message.draft.componentsV2=[{id:'text',type:'text_display',content:'Welcome'},
      {id:'gallery',type:'media_gallery',items:[{id:'banner',url:'{announcement.image}'}]}];
    const response=await send({message,artwork:{...defaultAnnouncementArtwork,width:320,height:180}});
    expect(response.status).toBe(200);
    const body=post.mock.calls[0][1]?.body;
    expect(body).toBeInstanceOf(FormData);
    const form=body as FormData;
    const payload=JSON.parse(String(form.get('payload_json')));
    expect(payload.flags).toBe(32768);
    expect(payload.components.find((block:{type:number})=>block.type===12)).toMatchObject({
      items:[{media:{url:'attachment://welcome-card.webp'}}],
    });
    const file=form.get('files[0]') as File;
    expect(file.name).toBe('welcome-card.webp');
    expect(file.type).toBe('image/webp');
    expect(Buffer.from(await file.arrayBuffer()).subarray(8,16).toString('ascii')).toContain('WEBP');
    expect(await response.json()).toMatchObject({testReceipt:{token:expect.any(String)}});
  });
  it('passes through a browser lossless banner unchanged after normal authorization and never saves it',async()=>{
    const artwork={...defaultAnnouncementArtwork,width:1400,height:400,canvasRadius:40};
    const generated=await renderAnnouncementArtwork(artwork,{title:'Browser sample'});
    const image=new Blob([Uint8Array.from(generated.bytes)],{type:'image/webp'});
    const upload=(overrides:Record<string,unknown>={})=>handleAnnouncements(new Request('https://intendant.test/api/guilds/'+guild+'/announcements',{
      method:'POST',headers:{'Content-Type':announcementTestArtworkMime},body:packAnnouncementTestArtwork({testSend:true,kind:'join',testChannelId:regular,
        nonce:'abcdef123456abcdef123456',message:defaultAnnouncementMessage('join'),artwork,...overrides},image),
    }),env,guild,post);
    expect((await upload({artwork:defaultAnnouncementArtwork})).status).toBe(400);
    expect((await upload({testSend:false})).status).toBe(400);
    mocks.csrf.mockResolvedValueOnce(false);
    expect((await upload()).status).toBe(403);
    mocks.access.mockReturnValueOnce({canSend:true,canEmbed:true,canAttach:false});
    expect((await upload()).status).toBe(403);
    expect(post).not.toHaveBeenCalled();
    prepare.mockReturnValueOnce({bind:()=>({all:async()=>({results:[]})})});
    const removed=await upload({artwork:{...artwork,backgroundImage:{assetId:'removed-image'}}});
    expect(removed.status).toBe(400);
    expect(await removed.json()).toMatchObject({code:'INVALID_BACKGROUND'});
    expect(post).not.toHaveBeenCalled();
    prepare.mockClear();
    const response=await upload();
    expect(response.status).toBe(200);
    const form=post.mock.calls[0][1]?.body as FormData;
    const file=form.get('files[0]') as File;
    expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(generated.bytes))).toBe(true);
    expect(await response.json()).toMatchObject({testReceipt:{token:expect.any(String)}});
    expect(prepare).not.toHaveBeenCalled();expect(batch).not.toHaveBeenCalled();
  });
  it('never treats a bannerless delivery as a successful visual test',async()=>{
    prepare.mockReturnValue({bind:()=>({all:async()=>({results:[]})})});
    const response=await send({artwork:{width:720,height:320,layout:'text-only',background:'#20232b',foreground:'#f6f7fb',
      accent:'#3f5678',backgroundImage:{assetId:'missing-test-image'},sendWithoutArtworkOnFailure:true}});
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({code:'INVALID_BACKGROUND'});
    expect(post).not.toHaveBeenCalled();
  });
  it('rejects nonowners, stale ownership, external channels, public Ban targets and failed CSRF',async()=>{
    expect((await send({testChannelId:foreign})).status).toBe(403);
    expect((await send({kind:'ban',testChannelId:regular})).status).toBe(403);
    mocks.authorize.mockResolvedValueOnce({ok:true,guild:{owner:false,name:'Fixture server'}});
    expect((await send()).status).toBe(403);
    mocks.context.mockResolvedValueOnce({guild:{owner_id:other},channels:[{id:regular,type:0}]});
    expect((await send()).status).toBe(403);
    mocks.csrf.mockResolvedValueOnce(false);
    expect((await send()).status).toBe(403);
    expect(post).not.toHaveBeenCalled();
  });
});
