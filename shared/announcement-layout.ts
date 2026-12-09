import { announcementComposerIssue, parseAnnouncementMessage, validateAnnouncementMessage, type AnnouncementMessage } from './announcement-message';

const schema='intendant.announcement-layout';
const maxLength=256_000;
const id=/^[0-9]{17,20}$/;
const ref=/^[a-zA-Z0-9_-]{1,100}$/;
const channelUrl=/^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/channels\/(\d{17,20})\/(\d{17,20})\/?$/i;
export type LayoutLink={id:string;name:string};
export type LayoutMedia=LayoutLink&{discordFetchUrl:string;previewUrl:string};
type Mappings={channels:Record<string,string>;media:Record<string,string>;dropLegacyAttachments:boolean};
export const emptyLayoutMappings:Mappings={channels:{},media:{},dropLegacyAttachments:false};

function discordChannel(value:string) {
  const m=channelUrl.exec(value.trim());
  return m?{guild:m[1],channel:m[2]}:undefined;
}

function studioAsset(value:string) {
  const m=/^(?:https:\/\/[^/]+)?\/api\/(?:guilds\/\d{17,20}\/media\/([A-Za-z0-9_-]{1,100})\/content|media\/public\/([A-Za-z0-9_-]{1,100})\/[^/?#]+)(?:[?#].*)?$/i.exec(value);
  return m?.[1]??m?.[2];
}

function mapUrls(message:AnnouncementMessage, link:(v:string)=>string, media:(v:string)=>string):AnnouncementMessage {
  const draft=structuredClone(message.draft);
  draft.linkButtons=draft.linkButtons.map(button=>({...button,url:link(button.url)}));
  draft.embeds=draft.embeds.map(embed=>{
    const next={...embed};
    for(const key of ['imageUrl','thumbnailUrl','authorIconUrl','footerIconUrl'] as const) {
      if (typeof next[key]==='string') next[key]=media(next[key]);
    }
    if(next.url)next.url=link(next.url);
    if(next.authorUrl)next.authorUrl=link(next.authorUrl);
    return next;
  });
  function mapBlocks(blocks:typeof draft.componentsV2):typeof draft.componentsV2 {
    return blocks.map(block=>{
      if(block.type==='container')return {...block,blocks:mapBlocks(block.blocks)};
      if(block.type==='media_gallery')return {...block,items:block.items.map(item=>({...item,url:media(item.url)}))};
      if(block.type==='action_row')return {...block,buttons:block.buttons.map(button=>({...button,url:link(button.url)}))};
      if(block.type==='section'&&block.accessory) {
        const accessory=block.accessory;
        return {...block,accessory:{...accessory,url:accessory.type==='thumbnail'?media(accessory.url):link(accessory.url)}};
      }
      return block;
    });
  }
  draft.componentsV2=mapBlocks(draft.componentsV2);
  return {mode:message.mode,draft};
}

export function exportAnnouncementLayout(message:AnnouncementMessage,guildId:string,channels:readonly LayoutLink[]=[],assets:readonly LayoutMedia[]=[]) {
  const channelNames:Record<string,string>={},imageNames:Record<string,string>={};
  const safe=mapUrls(message,v=>{
    const match=discordChannel(v);
    if (match?.guild===guildId) {
      const name=channels.find(channel=>channel.id===match.channel)?.name;
      if(name)channelNames[match.channel]=name;
    }
    return v;
  },v=>{
    const asset=studioAsset(v);
    if(!asset)return v;
    const name=assets.find(row=>row.id===asset)?.name;
    if(name)imageNames[asset]=name;
    return 'intendant-media:'+asset;
  });
  return JSON.stringify({schema,version:1,sourceGuild:guildId,message:safe,channelNames,imageNames},null,2);
}

type LayoutReference=LayoutLink&{type:'channel'|'media'};
export function reviewAnnouncementLayout(raw:string,targetGuild:string,channels:readonly LayoutLink[],assets:readonly LayoutMedia[],
  mappings:Mappings,variables:Record<string,string>,hasArtwork:boolean):{
    issue?:string;draft?:AnnouncementMessage;references:LayoutReference[];hasLegacyAttachments?:boolean;
  } {
  const failure=(issue:string)=>({issue,references:[]});
  if(raw.length>maxLength)return failure('This layout JSON is too large.');
  let parsed:unknown;
  try {parsed=JSON.parse(raw);} catch {return failure('Paste valid Intendant announcement layout JSON.');}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return failure('This is not an Intendant announcement layout.');
  const {schema:format,version,sourceGuild,message,channelNames,imageNames}=parsed as Record<string,unknown>;
  if(format!==schema||version!==1||typeof sourceGuild!=='string'||!id.test(sourceGuild))return failure('Use an Intendant announcement layout exported with version 1.');
  const design=parseAnnouncementMessage(message);
  if(!design)return failure('This layout contains invalid message fields or blocks.');
  function label(values:unknown,key:string) {
    if(!values||typeof values!=='object'||!Object.hasOwn(values,key))return key;
    const name=(values as Record<string,unknown>)[key];
    return typeof name==='string'&&name.trim()?name.trim().slice(0,100):key;
  }
  const references=new Map<string,LayoutReference>();
  let missing=false;
  const next=mapUrls(design,value=>{
    const link=discordChannel(value);
    if(!link||link.guild!==sourceGuild)return value;
    if (link.guild===targetGuild&&channels.some(channel=>channel.id===link.channel))return value;
    references.set('channel:'+link.channel,{id:link.channel,name:label(channelNames,link.channel),type:'channel'});
    const target=channels.find(channel=>channel.id===mappings.channels[link.channel]);
    if(!target){missing=true;return value;}
    return 'https://discord.com/channels/'+targetGuild+'/'+target.id;
  },value=>{
    const key=value.startsWith('intendant-media:')?value.slice('intendant-media:'.length):studioAsset(value);
    if(!key||!ref.test(key)) return value;
    const same=sourceGuild===targetGuild?assets.find(asset=>asset.id===key):undefined;
    if(same)return same.discordFetchUrl;
    references.set('media:'+key,{id:key,name:label(imageNames,key),type:'media'});
    const target=assets.find(asset=>asset.id===mappings.media[key]);
    if(!target){missing=true;return value;}
    return target.discordFetchUrl;
  });
  const hasLegacyAttachments=next.draft.attachments.length>0;
  const report={references:[...references.values()],hasLegacyAttachments};
  if(missing)return {...report,issue:'Choose replacements for the server channels and media used in this layout.'};
  if(hasLegacyAttachments&&!mappings.dropLegacyAttachments)return {...report,issue:'Choose whether to remove unsupported legacy attachments before importing.'};
  if(hasLegacyAttachments)next.draft.attachments=[];
  const issue=announcementComposerIssue(validateAnnouncementMessage(next,variables,hasArtwork),hasArtwork);
  return issue?{...report,issue}:{...report,draft:next};
}
