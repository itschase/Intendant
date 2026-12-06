import { bannerEvents, type BannerEvent } from '../../shared/announcement-design';
import { bannerProfile, type BannerProfile } from '../../shared/announcement-profile';
import { announcementPresetAvatarGeometry, type AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import { getGuildMediaBinaryRecords } from './embeds-store';
import { bannerUploadMax, decodeBannerPng, limitedBytes } from './announcement-png-input';
import type { FetchLike } from './discord-api';

type AvatarSize = 128 | 256 | 512;
export function bannerNeedsAvatar(card:AnnouncementArtworkSettings) {
  return card.layers ? card.layers.some(layer=>layer.kind==='avatar') :
    Boolean(card.avatar && card.layout!=='text-only' && card.badge!=='hidden');
}

export function bannerAvatarSize(card:AnnouncementArtworkSettings):AvatarSize {
  function span(w:number,h:number,style?:{fit:string;zoom:number}) {
    return (style?.fit==='contain'?Math.min(w,h):Math.max(w,h))*(style?.zoom??100)/100;
  }
  const diameter=2*announcementPresetAvatarGeometry(card).radius;
  const wanted=card.layers?Math.max(0,...card.layers.filter(layer=>layer.kind==='avatar').map(layer=>
    span(card.width*layer.width/100,card.height*layer.height/100,layer.photo))):span(diameter,diameter,card.avatar);
  return wanted>256?512:wanted>128?256:128;
}

export function avatarPngUrl(id:string,profile:BannerProfile,guildId?:string,size:AvatarSize=128) {
  if(!/^\d{17,20}$/.test(id))return null;
  const p=bannerProfile(profile),base='https://cdn.discordapp.com/';
  if(p.guildAvatarHash&&guildId&&/^\d{17,20}$/.test(guildId))return base+'guilds/'+guildId+'/users/'+id+'/avatars/'+p.guildAvatarHash+'.png?size='+size;
  if(p.avatarHash)return base+'avatars/'+id+'/'+p.avatarHash+'.png?size='+size;
  const index=p.discriminator&&p.discriminator!=='0'?Number(p.discriminator)%5:Number((BigInt(id)>>22n)%6n);
  return base+'embed/avatars/'+index+'.png';
}
const recentBackgrounds = new Map<string,Awaited<ReturnType<typeof decodeBannerPng>>>();
export async function loadBannerInputs(db:D1Database,guild:string,card:AnnouncementArtworkSettings,id:string,profile:BannerProfile,fetcher:FetchLike) {
  const size=bannerAvatarSize(card);
  const avatarPromise=bannerNeedsAvatar(card)?(async()=>{
    // Prefer the member's server image, then their global image. Retry at a smaller
    // CDN size only for an oversized response; don't issue a chain of timed-out requests.
    const first=avatarPngUrl(id,profile,guild,size);
    const alternate=profile.guildAvatarHash&&profile.avatarHash?avatarPngUrl(id,{...profile,guildAvatarHash:undefined},guild,size):null;
    const smaller=size===512?avatarPngUrl(id,profile,guild,256):null;
    const signal=AbortSignal.timeout(3500);
    for(const url of [...new Set([first,alternate,smaller])]) {
      if(!url||signal.aborted)continue;
      try{
        const response=await fetcher(url,{redirect:'error',signal});
        const bytes=response.ok?await limitedBytes(response.body,size===512?600_000:300_000):null;
        const avatar=bytes?await decodeBannerPng(bytes):null;
        if(avatar)return avatar;
      }catch{if(signal.aborted)break;}
    }
    return null;
  })():null;
  const assetIds=[...new Set([card.backgroundImage?.assetId,...card.layers?.filter(x=>x.kind==='image').map(x=>x.assetId)??[]]
    .filter((v):v is string=>Boolean(v)))];
  const fetchIds=assetIds.filter(id=>!recentBackgrounds.has(guild+':'+id));
  const inspectCached=assetIds.filter(id=>!fetchIds.includes(id));
  const confirmCache=inspectCached.length?db.prepare("SELECT id FROM guild_media_assets WHERE guild_id=? AND id IN ("+inspectCached.map(()=>'?').join(',')+") AND data_base64 IS NOT NULL")
    .bind(guild,...inspectCached).all<{id:string}>().then(x=>new Set(x.results.map(y=>y.id))):Promise.resolve(new Set<string>());
  const assetsPromise=Promise.all([getGuildMediaBinaryRecords(db,guild,fetchIds),confirmCache]).then(async ([assets,confirmed])=>{
    for(const id of inspectCached)if(!confirmed.has(id))recentBackgrounds.delete(guild+':'+id);
    const entries=await Promise.all(assets.filter(a=>a.contentType==='image/png').map(async a=>[a.id,await decodeBannerPng(a.bytes)] as const));
    for(const [id,value] of entries)if(value){
      const key=guild+':'+id;recentBackgrounds.delete(key);recentBackgrounds.set(key,value);
      if(recentBackgrounds.size>6)recentBackgrounds.delete(recentBackgrounds.keys().next().value!);
    }
    return Object.fromEntries(assetIds.map(id=>[id,recentBackgrounds.get(guild+':'+id)] as const)
      .filter((e):e is readonly [string,NonNullable<typeof e[1]>]=>Boolean(e[1])));
  });
  const [avatar,imageLayers]=await Promise.all([avatarPromise,assetsPromise]);
  const background=card.backgroundImage?imageLayers[card.backgroundImage.assetId]??null:null;
  const missing=assetIds.some(id=>!Object.hasOwn(imageLayers,id));
  return {avatar,background,imageLayers,missing};

}
export function bannerVariables(data:{memberId:string;profile:BannerProfile;guildId:string;guildName:string;kind:BannerEvent;title:string;
  at:number;members?:number;boosts?:number;fallbackName?:string}) {
  const {memberId,guildId,guildName,kind,title,at,members,boosts}=data, p=bannerProfile(data.profile);
  const member=p.displayName??p.username??data.fallbackName??'Member';
  const suffix=(n:number)=>n%100>=11&&n%100<=13?'th':({1:'st',2:'nd',3:'rd'} as Record<number,string>)[n%10]??'th';
  return {'member.name':member,'member.username':p.username??member,'member.id':memberId,'member.mention':/^\d{17,20}$/.test(memberId)?'<@'+memberId+'>':member,
    'server.name':guildName,'server.id':guildId,'server.members':members===undefined?'':String(members),
    'server.members.ordinal':members===undefined?'':String(members)+suffix(members),
    'server.boosts':boosts===undefined?'':String(boosts),'event.title':title||bannerEvents[kind].title,
    'event.type':kind,'event.date':new Date(at).toISOString().slice(0,10)};
}
export async function saveBannerBackground(db:D1Database,guildId:string,owner:string,stream:ReadableStream<Uint8Array>|null,name:string) {
  const bytes=await limitedBytes(stream,bannerUploadMax);
  const image=bytes?await decodeBannerPng(bytes):null;
  if(!bytes||!image)return null;
  const id=crypto.randomUUID();
  const chunks:string[]=[];for(let i=0;i<bytes.length;i+=0x4000)chunks.push(String.fromCharCode(...bytes.subarray(i,i+0x4000)));
  const label=Array.from(name).filter(c=>c.charCodeAt(0)>=32&&c.charCodeAt(0)!==127).join('').slice(0,90).trim()||'Announcement background';
  await db.prepare(`INSERT INTO guild_media_assets (id,guild_id,name,kind,source_type,content_type,byte_size,width,height,data_base64,created_by_user_id,created_at)
    VALUES (?,?,?,'banner','uploaded','image/png',?,?,?,?,?,?)`).bind(id,guildId,label,bytes.length,image.width,image.height,btoa(chunks.join('')),owner,new Date().toISOString()).run();
  return {id,name:label};
}
