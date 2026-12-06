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
