import { bannerEvents, type BannerEvent } from './announcement-design';

export type BannerProfile={displayName?:string;username?:string;avatarHash?:string;guildAvatarHash?:string;discriminator?:string};
const hash=(value:unknown)=>typeof value==='string'&&/^(?:a_)?[a-f0-9]{32}$/i.test(value)?value:undefined;
const name=(value:unknown)=>typeof value==='string'?Array.from(value.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ._’'-]/gu,' ').replace(/\s+/g,' ').trim()).slice(0,64).join('')||undefined:undefined;
export function bannerProfile(value:unknown):BannerProfile {
  if(!value||typeof value!=='object'||Array.isArray(value))return {};
  const x=value as Record<string,unknown>;
  const displayName=name(x.displayName),username=name(x.username),avatarHash=hash(x.avatarHash),guildAvatarHash=hash(x.guildAvatarHash);
  const discriminator=typeof x.discriminator==='string'&&/^(?:0|[0-9]{4})$/.test(x.discriminator)?x.discriminator:undefined;
  return {...(displayName?{displayName}:{}),...(username?{username}:{}),...(avatarHash?{avatarHash}:{}),...(guildAvatarHash?{guildAvatarHash}:{}),...(discriminator?{discriminator}:{})};
}

// Keep browser sample text and generated attachments on the same normalized inputs.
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
export function bannerInitials(value:string) {
  return value.trim().split(/\s+/u).slice(0,2)
    .map(part=>part.match(/^\P{Mark}\p{Mark}*/u)?.[0]??'').join('');
}
