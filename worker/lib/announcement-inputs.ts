import { bannerEvents, type BannerEvent } from '../../shared/announcement-design';
import { bannerProfile, type BannerProfile } from '../../shared/announcement-profile';
import { announcementPresetAvatarGeometry, type AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import { getGuildMediaBinaryRecords } from './embeds-store';
import { bannerUploadMax, decodeBannerPng, limitedBytes, type BannerRaster } from './announcement-png-input';
import { decodeDiscordAvatar } from './announcement-avatar-decode';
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
export type BannerAvatarMode='profile'|'default'|'initials'|'none'|'browser';

export async function decodePreviewAvatarPng(value:unknown) {
  if(typeof value!=='string'||value.length<60||value.length>350_000||value.length%4!==0||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value))return null;
  try{
    const raw=atob(value);
    const bytes=Uint8Array.from(raw,char=>char.charCodeAt(0));
    return await decodeBannerPng(bytes,512);
  }catch{return null;}
}

const cdnHosts=new Set(['cdn.discordapp.com','media.discordapp.net']);
const cdnPath=/^\/(?:avatars\/\d{17,20}\/(?:a_)?[a-f0-9]{32}|guilds\/\d{17,20}\/users\/\d{17,20}\/avatars\/(?:a_)?[a-f0-9]{32}|embed\/avatars\/[0-5])\.(?:png|webp|jpe?g)$/i;
const maxAvatarBytes=600_000;
function allowedAvatarUrl(url:URL) {
  return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&cdnHosts.has(url.hostname)&&cdnPath.test(url.pathname);
}

async function fetchAvatarCandidate(root:URL,fetcher:FetchLike,signal:AbortSignal) {
  let url=root;
  for(let redirect=0;redirect<2;redirect++){
    if(!allowedAvatarUrl(url))return null;
    const response=await fetcher(url.href,{redirect:'manual',signal,
      headers:{Accept:url.pathname.endsWith('.webp')?'image/webp,image/png;q=0.8':'image/png,image/webp;q=0.8'}});
    if(response.status>=300&&response.status<400){
      await response.body?.cancel().catch(()=>{});
      const target=response.headers.get('Location');if(!target)return null;
      url=new URL(target,url);
      continue;
    }
    const declared=Number(response.headers.get('content-length'));
    if(!response.ok||declared>maxAvatarBytes){
      await response.body?.cancel().catch(()=>{});
      return null;
    }
    const bytes=await limitedBytes(response.body,maxAvatarBytes);
    return bytes?decodeDiscordAvatar(bytes):null;
  }
  return null;
}

export async function loadDiscordBannerAvatar(id:string,profile:BannerProfile,guildId:string,size:AvatarSize,fetcher:FetchLike) {
  const primary=avatarPngUrl(id,profile,guildId,size);
  if(!primary)return {avatar:null, avatarMode:'initials' as const};
  const mode=primary.includes('/embed/avatars/')?'default':'profile';
  const first=new URL(primary);
  const variant=(input:URL, ext:'webp'|'png', requestedSize?:AvatarSize, host?:string)=>{
    const url=new URL(input);
    url.pathname=url.pathname.replace(/\.(?:png|webp)$/i,'.'+ext);
    if(requestedSize)url.searchParams.set('size',String(requestedSize));
    if(host)url.hostname=host;
    return url;
  };
  const alternate=profile.guildAvatarHash&&profile.avatarHash
    ? avatarPngUrl(id,{...profile,guildAvatarHash:undefined},guildId,size) : null;
  const global=alternate?new URL(alternate):null;
  const lower=size===512?256:128;
  // Explicit WebP transcoding also recovers JPEG uploads without JPEG decode
  // on the Worker. Reserve attempts for another profile source and smaller CDN
  // renditions instead of retrying the same URL indefinitely.
  const candidates=mode==='default'?[first,variant(first,'png',undefined,'media.discordapp.net')]:
    [first,variant(first,'webp'),...(global?[global,variant(global,'webp')]:[]),
      variant(global??first,'png',lower),variant(global??first,'webp',lower,'media.discordapp.net')];
  const attempts=new Map(candidates.map(url=>[url.href,url]));
  const deadline=Date.now()+3900;
  for(const url of attempts.values()){
    const remaining=deadline-Date.now();
    if(remaining<=0)break;
    try{
      const avatar=await fetchAvatarCandidate(url,fetcher,AbortSignal.timeout(Math.min(1200,remaining)));
      if(avatar)return {avatar,avatarMode:mode};
    }catch{/* CDN format or network issue; try the next safe variant. */}
  }
  return {avatar:null,avatarMode:'initials' as const};
}

const recentBackgrounds = new Map<string,Awaited<ReturnType<typeof decodeBannerPng>>>();
export async function loadBannerInputs(db:D1Database,guild:string,card:AnnouncementArtworkSettings,id:string,profile:BannerProfile,fetcher:FetchLike,previewAvatar?:BannerRaster) {
  const avatarPromise=bannerNeedsAvatar(card)
    ? previewAvatar?Promise.resolve({avatar:previewAvatar,avatarMode:'browser' as const})
      : loadDiscordBannerAvatar(id,profile,guild,bannerAvatarSize(card),fetcher)
    : Promise.resolve({avatar:null,avatarMode:'none' as const});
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
  const [{avatar,avatarMode},imageLayers]=await Promise.all([avatarPromise,assetsPromise]);
  const background=card.backgroundImage?imageLayers[card.backgroundImage.assetId]??null:null;
  const missing=assetIds.some(id=>!Object.hasOwn(imageLayers,id));
  return {avatar,avatarMode,background,imageLayers,missing};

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
