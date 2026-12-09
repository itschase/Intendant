import { isBannerEvent, type BannerEvent } from '../../shared/announcement-design';
import { isConfiguredValue, isValidSnowflake } from './http';

const lifetime=60*60*1000;
const encoder=new TextEncoder();
interface TestScope {
  guildId:string;
  userId:string;
  channelId:string;
  kind:BannerEvent;
}
export type AnnouncementTestReceipt=TestScope & {messageId:string; format:'classic'|'v2'; expiresAt:number};

async function signer(secret:string) {
  return crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const signature=(context:string, body:string)=>encoder.encode('intendant/announcement-test/v1/'+context+':'+body);

export async function announcementTestNonce(secret:string|undefined,scope:TestScope,clientNonce:string) {
  if(!secret||!isConfiguredValue(secret)) return null;
  const data=JSON.stringify([scope.guildId,scope.userId,scope.channelId,scope.kind,clientNonce]);
  const signed=await crypto.subtle.sign('HMAC',await signer(secret),signature('nonce',data));
  return 't'+hex(new Uint8Array(signed)).slice(0,24);
}

export async function signAnnouncementTestReceipt(secret:string|undefined,data:Omit<AnnouncementTestReceipt,'expiresAt'>, now=Date.now()) {
  if(!secret||!isConfiguredValue(secret)) return null;
  const expiresAt=now+lifetime;
  const body=btoa(JSON.stringify({...data,expiresAt})).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  const signed=await crypto.subtle.sign('HMAC',await signer(secret),signature('receipt',body));
  return {token:body+'.'+hex(new Uint8Array(signed)), expiresAt};
}

export async function readAnnouncementTestReceipt(secret:string|undefined, token:unknown, guildId:string, userId:string, now=Date.now()):Promise<AnnouncementTestReceipt|null> {
  if(!secret||!isConfiguredValue(secret)||typeof token!=='string'||token.length>550) return null;
  const match=/^([A-Za-z0-9_-]+)\.([a-f0-9]{64})$/.exec(token);
  if(!match) return null;
  const [,body,mac]=match;
  const bytes=Uint8Array.from(mac.match(/.{2}/g)!,n=>parseInt(n,16));
  if(!await crypto.subtle.verify('HMAC',await signer(secret),bytes,signature('receipt',body))) return null;
  try {
    const data=JSON.parse(atob(body.replace(/-/g,'+').replace(/_/g,'/'))) as Partial<AnnouncementTestReceipt>;
    if(data.guildId!==guildId||data.userId!==userId||!isBannerEvent(data.kind)||
       typeof data.channelId!=='string'||typeof data.messageId!=='string'||
       !isValidSnowflake(data.channelId)||!isValidSnowflake(data.messageId)||
       (data.format!=='classic'&&data.format!=='v2')||
       typeof data.expiresAt!=='number'||data.expiresAt<=now||data.expiresAt>now+lifetime) return null;
    return data as AnnouncementTestReceipt;
  } catch { return null; }
}
