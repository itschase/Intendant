export const bannerEvents = {
  join: { title: 'Welcome', defaultMessage: 'Welcome {member.mention} to **{server.name}**!' },
  leave: { title: 'Goodbye', defaultMessage: '{member.name} left **{server.name}**.' },
  boost: { title: 'Server Boost', defaultMessage: 'Thank you {member.mention} for boosting **{server.name}**!' },
  ban: { title: 'Ban', defaultMessage: '{member.name} was banned from **{server.name}**.' },
} as const;
export type BannerEvent = keyof typeof bannerEvents;
export function isBannerEvent(value: unknown): value is BannerEvent { return typeof value === 'string' && Object.hasOwn(bannerEvents, value); }
export const defaultBannerRuleId = (kind: BannerEvent) => 'announcement-' + kind;
export const bannerInlineTemplateId = (guild: string) => 'alert_tpl_announcement_' + guild;
export const bannerVariableChoices = [
  ['member.name', 'Display name'], ['member.username', 'Username'], ['member.id', 'Member ID'],
  ['server.name', 'Server name'], ['server.id', 'Server ID'], ['server.members', 'Member count'],
  ['server.members.ordinal', 'Member count (ordinal)'], ['server.boosts', 'Boost count'],
  ['event.title', 'Announcement title'], ['event.type', 'Event type'], ['event.date', 'Event date'],
] as const;
export const bannerMessageVariables = [...bannerVariableChoices, ['member.mention', 'Member mention (no ping)']] as const;
export type PhotoStyle = {fit: 'cover'|'contain'|'stretch'; zoom: number; focalX: number; focalY: number; radius: number; opacity: number; borderWidth: number; borderColor: string; rotation: number; corners?: [number,number,number,number]};
export type BannerBackground = PhotoStyle & {assetId: string; overlayColor: string; overlayOpacity: number};
export type BannerTypography = { font: 'sans' | 'serif' | 'mono' | 'pixel'; fontSize: number; fontWeight: number; tracking: number; leading: number;
  italic: boolean; casing: 'none'|'uppercase'|'lowercase'; wrap: boolean; outline: number; outlineColor: string;
  shadowColor: string; shadowOpacity: number; shadowX: number; shadowY: number; shadowBlur: number };
export const photoDefaults: PhotoStyle = {fit:'cover',zoom:100,focalX:50,focalY:50,radius:0,opacity:100,borderWidth:0,borderColor:'#ffffff',rotation:0};
export const bannerTextDefaults: BannerTypography = {font:'sans',fontSize:38,fontWeight:600,tracking:0,leading:110,italic:false,casing:'none',
  wrap:true,outline:0,outlineColor:'#000000',shadowColor:'#000000',shadowOpacity:0,shadowX:0,shadowY:2,shadowBlur:2};
export const designHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
function fields<T extends object>(value: unknown, defaults: T, bounds: Record<string,[number,number]>, options: Record<string, readonly string[]>) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {...defaults} as Record<string,unknown>;
  for (const [key, fallback] of Object.entries(defaults)) {
    const item = (value as Record<string,unknown>)[key];
    if (item === undefined) continue;
    const pair = bounds[key], choices = options[key];
    if (pair ? !(typeof item === 'number' && Number.isInteger(item) && item >= pair[0] && item <= pair[1]) :
      choices ? !(typeof item === 'string' && choices.includes(item)) :
      typeof fallback === 'boolean' ? typeof item !== 'boolean' : !designHex(item)) return null;
    out[key] = item;
  }
  return out as T;
}
export function parseBannerPhoto(value: unknown) {
  const base=fields(value,photoDefaults,{zoom:[100,300],focalX:[0,100],focalY:[0,100],radius:[0,600],opacity:[0,100],borderWidth:[0,32],rotation:[-180,180]},
    {fit:['cover','contain','stretch']});
  if(!base)return null;
  const corners=(value as Record<string,unknown>).corners;
  if(corners===undefined)return base;
  if(!Array.isArray(corners)||corners.length!==4||corners.some(r=>!Number.isInteger(r)||r<0||r>600))return null;
  return {...base,corners:corners as NonNullable<PhotoStyle['corners']>};
}
export function parseBannerBackground(value: unknown): BannerBackground | null {
  const photo=parseBannerPhoto(value);
  const b=value as Record<string,unknown> | null;
  if (!photo || typeof b?.assetId !== 'string' || !/^[a-zA-Z0-9_-]{1,96}$/.test(b.assetId)) return null;
  const style=fields(value,{overlayColor:'#000000',overlayOpacity:0},{overlayOpacity:[0,100]},{});
  return style ? {...photo,...style,assetId:b.assetId} : null;
}
export const parseBannerTypography = (value: unknown) => fields(value,bannerTextDefaults,
  {fontSize:[6,140],fontWeight:[100,900],tracking:[-4,30],leading:[70,220],outline:[0,5],shadowOpacity:[0,100],shadowX:[-30,30],shadowY:[-30,30],shadowBlur:[0,8]},
  {font:['sans','serif','mono','pixel'],casing:['none','uppercase','lowercase']});

export const bannerVariableAliases:Readonly<Record<string,string>> = {
  user:'member.mention', 'user.mention':'member.mention', 'user.username':'member.username', 'user.id':'member.id',
  membercount:'server.members','membercount.ordinal':'server.members.ordinal',
};

export function renderBannerMessage(raw:string, values:Record<string,string>) {
  const keys = new Set<string>(bannerMessageVariables.map(([key])=>key));
  return raw.replace(/\{\{\s*([a-z.]+)\s*\}\}|\{([a-z.]+)\}/g,(whole,a:string|undefined,b:string|undefined)=>{
    const input=a??b??'';
    const key=Object.hasOwn(bannerVariableAliases,input)?bannerVariableAliases[input]:input;
    return keys.has(key)?(values[key]??''):whole;
  });
}

export function bannerPlainDraft(content:string) { return {content,embeds:[],linkButtons:[],attachments:[],componentsV2:[]}; }
