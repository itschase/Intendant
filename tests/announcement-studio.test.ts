import {expect,it} from 'vitest';
import {defaultAnnouncementArtwork, parseAnnouncementArtwork} from '../shared/announcement-artwork';
import {bannerTextDefaults, photoDefaults, renderBannerMessage} from '../shared/announcement-design';
import {normalizeCommunityDispatch} from '../shared/community-events';
import {avatarPngUrl} from '../worker/lib/announcement-inputs';
import {renderAnnouncementArtwork} from '../worker/lib/announcement-artwork';
import {decodeBannerPng} from '../worker/lib/announcement-png-input';

const solid=(r:number,g:number,b:number)=>({width:8,height:8,rgba:new Uint8Array(Array.from({length:64},()=>[r,g,b,255]).flat())});
it('paints actual uploaded and profile images, separately rounded corners and opacity in the output',async()=>{
  const assetId='background-used-only-for-fixture';
  const card={...defaultAnnouncementArtwork,width:320,height:180,format:'png',canvasRadius:24,edge:'none',
    backgroundImage:{...photoDefaults,assetId,overlayOpacity:0,overlayColor:'#000000'},
    layers:[{kind:'avatar',x:25,y:25,width:50,height:50,opacity:100,color:'#111111',
      photo:{...photoDefaults, corners:[22,0,0,0],borderWidth:0}}]};
  const output=await renderAnnouncementArtwork(card,{title:'Welcome',avatar:solid(220,70,40),background:solid(30,80,190)});
  const png=(await decodeBannerPng(output.bytes))!;
  const pixel=(x:number,y:number)=>[...png.rgba.slice((y*320+x)*4,(y*320+x)*4+4)];
  expect(pixel(0,0)[3]).toBe(0);
  expect(pixel(30,25)).toEqual([30,80,190,255]);
  expect(pixel(80,45)).toEqual([30,80,190,255]);
  expect(pixel(238,46)).toEqual([220,70,40,255]);
  expect(pixel(160,90)).toEqual([220,70,40,255]);
});
it('renders fonts, variables and visual effects into the real image and uses event-specific names',async()=>{
  const render = (font:'sans'|'serif'|'mono',shadowOpacity:number)=>renderAnnouncementArtwork({...defaultAnnouncementArtwork,width:320,height:180,format:'png',
    layers:[{kind:'text', x:6,y:14,width:90,height:65,color:'#ffffff',opacity:100,text:'{member.username}\n{server.name}',
      typography:{...bannerTextDefaults,font,fontSize:28,tracking:2,shadowOpacity,shadowColor:'#d4391a',shadowX:5,shadowY:5,outline:1}}]},
    {title:'unused',kind:'boost',variables:{server:'Chadders',rule:'Boost',values:{'member.username':'Élise'}}});
  const [a,b,c]=await Promise.all([render('sans',80),render('serif',80),render('mono',0)]);
  expect(a.filename).toBe('boost-card.png');
  expect(a.bytes).not.toEqual(b.bytes);
  expect(a.bytes).not.toEqual(c.bytes);
  const png=(await decodeBannerPng(a.bytes))!;
  expect(png.rgba.includes(255)).toBe(true);
  expect(png.rgba.some((v,i)=>i%4===0&&v>100&&v>png.rgba[i+1]*1.6)).toBe(true);
  expect(renderBannerMessage('Hi {member.name}, {{server.members}}',{ 'member.name':'Chase','server.members':'125'})).toBe('Hi Chase, 125');
});
it('keeps verified Discord profile hashes on joins, leaves, bans and boost updates',()=>{
  const guild='100000000000000001',id='200000000000000001',avatar='a'.repeat(32),custom='b'.repeat(32);
  for (const t of ['GUILD_MEMBER_ADD','GUILD_MEMBER_REMOVE','GUILD_BAN_ADD','GUILD_MEMBER_UPDATE']){
    const event=normalizeCommunityDispatch({op:0,s:1,t,d:{guild_id:guild,user:{id,username:'aster',avatar},avatar:custom,
      premium_since:'2026-12-06T00:00:00Z'}},'x',1)!;
    expect(event.profile?.username).toBe('aster');
    expect(avatarPngUrl(id,event.profile!,guild)).toBe('https://cdn.discordapp.com/guilds/'+guild+'/users/'+id+'/avatars/'+custom+'.png?size=128');
  }
  expect(avatarPngUrl(id,{avatarHash:'https://elsewhere.invalid/anything'})).toMatch(/^https:\/\/cdn\.discordapp\.com\/embed\/avatars\/[0-5]\.png$/);
  expect(parseAnnouncementArtwork({...defaultAnnouncementArtwork,backgroundImage:{...photoDefaults,assetId:'https://foo.invalid',overlayColor:'#ffffff',overlayOpacity:0}})).toBeNull();
});
