import { bannerEvents, bannerMessageVariables, bannerPlainDraft, bannerVariableAliases, type BannerEvent } from './announcement-design';
import { announcementArtworkPayload, announcementMessageIssue, type AnnouncementArtworkSettings } from './announcement-artwork';
import { DISCORD_LIMITS, type EmbedValidationResult, escapeDiscordMentions, validateAndRenderEmbedDraft } from './embed-validation';
import type { ClassicEmbedSpec, ComponentsV2Block, EmbedMessageDraft, EmbedMessageMode } from './types';

export type AnnouncementMessage = { mode: 'plain' | EmbedMessageMode; draft: EmbedMessageDraft };
export function defaultAnnouncementMessage(event: BannerEvent): AnnouncementMessage {
  return { mode: 'plain', draft: bannerPlainDraft(bannerEvents[event].defaultMessage) };
}

type Dict = Record<string, unknown>;
const obj = (v: unknown): v is Dict => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const str = (v: unknown) => typeof v === 'string' && v.length <= 12_000;
const flag = (v: unknown) => typeof v === 'boolean';
const optional = (v: unknown, check: (x: unknown) => boolean) => v === undefined || check(v);
const list = (v: unknown, max: number, item: (x: unknown) => boolean) => Array.isArray(v) && v.length <= max && v.every(item);
const id = (v: Dict) => typeof v.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v.id);
const textFields = (item: Dict, keys: string[]) => keys.every(k => optional(item[k], str));
const button = (v: unknown) => obj(v) && id(v) && str(v.label) && str(v.url);
const field = (v: unknown) => obj(v) && id(v) && str(v.name) && str(v.value) && flag(v.inline) &&
  (v.missingBehavior === undefined || v.missingBehavior === 'hide_field' || v.missingBehavior === 'fallback') && optional(v.fallback, str);
const classic = (v: unknown) => obj(v) && id(v) && list(v.fields, 25, field) &&
  textFields(v, ['authorName','authorUrl','authorIconUrl','title','url','description','colorHex','thumbnailUrl','imageUrl','footerText','footerIconUrl','customTimestamp']) &&
  (v.timestampMode === undefined || (typeof v.timestampMode==='string' && ['none','now','event','custom'].includes(v.timestampMode)));
const attachment = (v: unknown) => obj(v) && str(v.mediaAssetId) && str(v.filename) && optional(v.description, str);
const block = (v: unknown, depth = 0): boolean => {
  if (!obj(v) || !id(v)) return false;
  switch (v.type) {
    case 'text_display': return str(v.content);
    case 'separator': return flag(v.divider) && (v.spacing === 1 || v.spacing === 2);
    case 'media_gallery': return list(v.items, 10, i => obj(i) && id(i) && str(i.url) && optional(i.description,str) && optional(i.spoiler,flag));
    case 'section': return list(v.texts, 3, str) && (v.accessory === undefined || (obj(v.accessory) && str(v.accessory.url) &&
      ((v.accessory.type === 'thumbnail' && optional(v.accessory.description,str)) ||
       (v.accessory.type === 'link_button' && str(v.accessory.label)))));
    case 'action_row': return list(v.buttons, 5, button);
    case 'container': return depth === 0 && optional(v.accentColorHex,str) && optional(v.spoiler,flag) && list(v.blocks,40,i=>block(i,depth+1));
    default: return false;
  }
};
// Bounds the walk before the embed validator inspects unknown, potentially nested input.
function bounded(value: unknown, depth = 0, nodes = { left: 5000 }): boolean {
  if (depth > 12 || --nodes.left < 0) return false;
  if (Array.isArray(value)) return value.every(item => bounded(item, depth + 1, nodes));
  return !obj(value) || Object.values(value).every(item=>bounded(item, depth+1, nodes));
}
export function parseAnnouncementMessage(value: unknown): AnnouncementMessage | null {
  if (!obj(value) || !obj(value.draft) || typeof value.mode !== 'string' || !['plain','classic','components_v2'].includes(value.mode) || !bounded(value)) return null;
  const d = value.draft, mode = value.mode;
  if (!str(d.content) || !list(d.embeds, 10, classic) || !list(d.linkButtons, 5, button) || !list(d.attachments, 10, attachment) ||
      !list(d.componentsV2, 40, blockValue => block(blockValue)) || !optional(d.suppressEmbeds,flag)) return null;
  return { mode, draft: d } as unknown as AnnouncementMessage;
}
export function announcementMessageFromRevision(mode: EmbedMessageMode, draft: unknown): AnnouncementMessage | null {
  const type = mode === 'classic' && obj(draft) && Array.isArray(draft.embeds) && !draft.embeds.length &&
    Array.isArray(draft.linkButtons) && !draft.linkButtons.length ? 'plain' : mode;
  return parseAnnouncementMessage({mode: type,draft});
}

export function activeAnnouncementDraft(message: AnnouncementMessage): EmbedMessageDraft {
  const d = message.draft;
  return message.mode === 'plain' ? {...bannerPlainDraft(d.content),attachments:d.attachments,suppressEmbeds:d.suppressEmbeds} : message.mode === 'classic' ?
    {...d, componentsV2: []} : {...d, content: '', embeds: [], linkButtons: [], suppressEmbeds: false};
}

const tokens = new Set<string>(bannerMessageVariables.map(([key])=>key));
function replaceAnnouncementTokens(text: string, variables: Record<string,string>, missing?: {found:boolean}) {
  return text.replace(/\{\{\s*([a-z.]+)\s*\}\}|\{([a-z.]+)\}/g, (whole, a?:string, b?:string) => {
    const input = a ?? b ?? '';
    const key = Object.hasOwn(bannerVariableAliases,input) ? bannerVariableAliases[input] : input;
    if (!tokens.has(key)) return whole;
    if (missing && !variables[key]?.trim()) missing.found=true;
    const value = (variables[key] ?? '').replace(/[{}]/g, c => c === '{' ? '｛' : '｝');
    // Only the verified dispatch-created member mention may render as a real mention; allowed_mentions prevents notifications.
    return key === 'member.mention' && /^<@\d{17,20}>$/.test(value) ? value : escapeDiscordMentions(value);
  });
}

function hydrate(value: unknown, variables: Record<string,string>, key = ''): unknown {
  if (typeof value === 'string') return key === 'id' || key === 'type' ? value : replaceAnnouncementTokens(value, variables);
  if (Array.isArray(value)) return value.map(item => hydrate(item,variables,key));
  if (obj(value)) return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,hydrate(v,variables,k)]));
  return value;
}
export const announcementImageToken='{announcement.image}';
const imagePlaceholder='attachment://intendant-announcement-generated.webp';
const marker=(value:string|undefined)=>value?.trim()===announcementImageToken?imagePlaceholder:value;
function mappedBlocks(input:ComponentsV2Block[],map:(url:string)=>string):ComponentsV2Block[] {
  return input.map(block=>block.type==='media_gallery'?{...block,items:block.items.map(item=>({...item,url:map(item.url)}))}:
    block.type==='container'?{...block,blocks:mappedBlocks(block.blocks,map)}:block);
}

export function validateAnnouncementMessage(message: AnnouncementMessage, variables: Record<string,string>, hasArtwork: boolean): EmbedValidationResult {
  const messageMode = message.mode === 'components_v2' ? 'components_v2' : 'classic';
  const source = activeAnnouncementDraft(message);
  const draft = hydrate(source,variables) as EmbedMessageDraft;
  draft.embeds=draft.embeds.map((embed,i)=>({...embed,imageUrl:marker(embed.imageUrl),fields:embed.fields.flatMap((field,j)=>{
    const missing={found:false};
    replaceAnnouncementTokens(source.embeds[i].fields[j].value,variables,missing);
    if (!missing.found || field.value.trim()) return [field];
    return field.missingBehavior==='fallback' ? [{...field,value:field.fallback??''}] : [];
  })}));
  draft.componentsV2 = mappedBlocks(draft.componentsV2,url=>marker(url)??url);
  if (messageMode === 'classic' && hasArtwork && !draft.content.trim() && !draft.embeds.length && !draft.linkButtons.length) draft.content = '​';
  const validation = validateAndRenderEmbedDraft({ messageMode, draft, variables, senderMode:'bot' });
  const error=(path:string,message:string)=>validation.errors.push({path,message,severity:'error'});
  const checkUrl=(url:string|undefined,allowGenerated=false)=>{
    if (url?.startsWith('attachment://') && !(allowGenerated && url===imagePlaceholder)) {
      error('media','Use a public HTTPS image or place the generated banner using '+announcementImageToken+'.');
    }
  };
  function checkBlocks(blocks:ComponentsV2Block[]) {
    for (const block of blocks) {
      if (block.type==='section') {
        if (block.texts.some(text=>!text.trim())) error('componentsV2','Each section needs nonempty text.');
        if (!block.accessory) error('componentsV2','A section needs an image or link button. Use a text display for text alone.');
        if (block.accessory?.type==='thumbnail') checkUrl(block.accessory.url);
      }
      if (block.type==='media_gallery') for (const item of block.items) checkUrl(item.url,true);
      if (block.type==='container') {
        if (!block.blocks.length) error('componentsV2','A container needs at least one block.');
        checkBlocks(block.blocks);
      }
    }
  }
  for(const e of validation.rendered.embeds) {
    checkUrl(e.imageUrl,true); checkUrl(e.thumbnailUrl); checkUrl(e.authorIconUrl); checkUrl(e.footerIconUrl);
  }
  checkBlocks(validation.rendered.componentsV2);
  if (!hasArtwork && usesCustomImagePlacement(validation)) error('media','Turn on the generated banner or remove its image placeholder.');
  validation.valid = validation.errors.length===0;
  return validation;
}
function replaceImageUrl(embeds:ClassicEmbedSpec[],replacement:string) {
  return embeds.map(e=>e.imageUrl===imagePlaceholder?{...e,imageUrl:replacement}:e);
}
function usesCustomImagePlacement(result:EmbedValidationResult) {
  function scan(blocks:ComponentsV2Block[]):boolean {
    return blocks.some(block=>block.type==='media_gallery'?block.items.some(item=>item.url===imagePlaceholder):
      block.type==='container'&&scan(block.blocks));
  }
  return result.rendered.embeds.some(e=>e.imageUrl===imagePlaceholder) || scan(result.rendered.componentsV2);
}
export function announcementComposerIssue(validation:EmbedValidationResult,hasArtwork:boolean) {
  if (validation.errors.length) return validation.errors[0].message;
  const custom=usesCustomImagePlacement(validation);
  if(hasArtwork&&!custom&&validation.rendered.componentsV2.length&&validation.stats.componentCount>DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX-2) {
    return 'Remove two components from this message or place the banner within an existing gallery.';
  }
  return announcementMessageIssue(validation,hasArtwork&&!custom);
}
export function previewAnnouncementMessage(result:EmbedValidationResult,bannerPreviewUrl:string|undefined):EmbedValidationResult {
  const replacement=bannerPreviewUrl??'';
  return {...result,rendered:{...result.rendered,
    embeds:replaceImageUrl(result.rendered.embeds,replacement),
    componentsV2:mappedBlocks(result.rendered.componentsV2,url=>url===imagePlaceholder?replacement:url),
  }};
}
export function announcementPayloadUsesEmbeds(payload:Record<string,unknown>|undefined):boolean {
  return Array.isArray(payload?.embeds) && payload.embeds.length > 0;
}

export function announcementTestPayload(kind:BannerEvent,result:EmbedValidationResult,artwork?:AnnouncementArtworkSettings|null) {
  const marker = '🧪 Test announcement · ' + bannerEvents[kind].title + ' (no member event)';
  const filename = (kind === 'leave' ? 'goodbye-card' : kind === 'boost' ? 'boost-card' : kind === 'ban' ? 'ban-card' : 'welcome-card') + '.webp';
  const payload = artwork ? announcementComposerPayload(result,filename,artwork.placement) : result.discordPayload;
  if (Array.isArray(payload.components) && (Number(payload.flags) & 32768)) {
    const size = (value:unknown):number => {
      if (!value || typeof value !== 'object') return 0;
      const part = value as {components?:unknown[];items?:unknown[];accessory?:unknown};
      return 1 + (part.components ?? part.items ?? []).reduce<number>((total,item)=>total+size(item),0) + size(part.accessory);
    };
    if (payload.components.reduce<number>((total,item)=>total+size(item),0)+1 > DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX ||
        result.stats.v2TextLength+marker.length > DISCORD_LIMITS.V2_TEXT_TOTAL_MAX) {
      return {issue:'Leave room for the test label by removing a component or shortening the text.'} as const;
    }
    return {payload:{...payload,components:[{type:10,content:marker},...payload.components]},filename} as const;
  }
  const content = [marker,typeof payload.content==='string' ? payload.content : ''].filter(Boolean).join('\n\n');
  if (content.length>DISCORD_LIMITS.CONTENT_MAX) return {issue:'Shorten the message to leave room for the test label.'} as const;
  return {payload:{...payload,content},filename} as const;
}

export function announcementComposerPayload(result:EmbedValidationResult,filename:string,placement?:AnnouncementArtworkSettings['placement']):Record<string,unknown> {
  const issue=announcementComposerIssue(result,true);
  if(issue)throw new Error(issue);
  if(!usesCustomImagePlacement(result))return announcementArtworkPayload(result,filename,placement);
  function replace(value:unknown, key?:string):unknown {
    if(key==='url'&&value===imagePlaceholder)return 'attachment://'+filename;
    if(Array.isArray(value))return value.map(item=>replace(item));
    if(obj(value))return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,replace(v,k)]));
    return value;
  }
  return replace(result.discordPayload) as Record<string,unknown>;
}
