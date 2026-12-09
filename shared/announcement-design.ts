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
export const bannerFontGroups = {
  'Sans and geometric': { sans: 'Noto Sans', manrope: 'Manrope', space: 'Space Grotesk', oxanium: 'Oxanium Bold', unbounded: 'Unbounded Semibold' },
  'Serif and editorial': { serif: 'Noto Serif', baskerville: 'Libre Baskerville', playfair: 'Playfair Display', fraunces: 'Fraunces', cormorant: 'Cormorant Garamond Semibold', dmserif: 'DM Serif Display' },
  'Bold display': { spartan: 'League Spartan Black', anton: 'Anton', archivo: 'Archivo Black', barlow: 'Barlow Condensed Black', bungee: 'Bungee', saira: 'Saira Condensed Bold', oswald: 'Oswald', lilita: 'Lilita One' },
  'Script and handwriting': { greatvibes: 'Great Vibes', mrdafoe: 'Mr Dafoe', pacifico: 'Pacifico', caveat: 'Caveat Bold', kalam: 'Kalam Bold' },
  'Monospace': { mono: 'Noto Sans Mono' },
} as const;
type FontGroup = keyof typeof bannerFontGroups;
export type BannerFont = { [K in FontGroup]: keyof (typeof bannerFontGroups)[K] }[FontGroup] | 'pixel';
export const bannerFontLabels = { ...Object.assign({}, ...Object.values(bannerFontGroups)), pixel: 'Pixel (legacy)' } as Record<BannerFont,string>;
const bannerFontValues = Object.keys(bannerFontLabels);
const weightedFonts:Partial<Record<BannerFont,number>>={
  spartan:900, oxanium:700, cormorant:600, archivo:900, barlow:900, saira:700, caveat:700, kalam:700, unbounded:600,
};
export function bannerFontNativeWeight(font:BannerFont) { return weightedFonts[font]??400; }
export const bannerTextSizeMax=220;

export const photoAdjustments = { blur: 0, darken: 0, exposure: 0, contrast: 100, saturation: 100 } as const;
export type BannerPhotoAdjustments = { -readonly [K in keyof typeof photoAdjustments]: number };
export const photoAdjustmentBounds: Record<keyof BannerPhotoAdjustments,[number,number]> = {
  blur:[0,24], darken:[0,100], exposure:[-60,80], contrast:[25,175], saturation:[0,200],
};
export function photoBrightness(style: Partial<BannerPhotoAdjustments>) {
  return (1 + (style.exposure ?? 0)/100) * (1 - (style.darken ?? 0)/100);
}
export type BannerPhotoShadow = {color:string;opacity:number;blur:number;spread:number;x:number;y:number};
export const photoShadowDefaults: BannerPhotoShadow = {color:'#000000',opacity:0,blur:8,spread:0,x:0,y:4};
export const photoShadowBounds: Record<Exclude<keyof BannerPhotoShadow,'color'>,[number,number]> = {
  opacity:[0,100],blur:[0,24],spread:[-16,24],x:[-64,64],y:[-64,64],
};
export type PhotoStyle = {fit: 'cover'|'contain'|'stretch'; zoom: number; focalX: number; focalY: number; radius: number; opacity: number; borderWidth: number; borderColor: string; borderOpacity?: number; shadow?: BannerPhotoShadow; rotation: number; corners?: [number,number,number,number]} & Partial<BannerPhotoAdjustments>;
export type BannerBackground = PhotoStyle & {assetId: string; overlayColor: string; overlayOpacity: number};
// Photo zoom changes source sampling, not the frame, its corner radius or its
// border width. Rotation belongs to the fixed frame and is about its center.
type PhotoPlacement = Pick<PhotoStyle, 'fit'|'zoom'|'focalX'|'focalY'|'rotation'>;
export function bannerPhotoFitPlacement(style:PhotoPlacement) {
  const alignment=style.focalX+'% '+style.focalY+'%';
  return {objectFit:style.fit==='stretch'?'fill' as const:style.fit,objectPosition:alignment,
    transformOrigin:alignment,scale:style.zoom/100,rotation:style.rotation};
}

export function bannerPhotoFitGeometry(frameWidth:number,frameHeight:number,sourceWidth:number,sourceHeight:number,
  style:Pick<PhotoPlacement,'fit'|'zoom'|'focalX'|'focalY'>) {
  const ratio=style.fit==='contain' ? Math.min(frameWidth/sourceWidth,frameHeight/sourceHeight) :
    Math.max(frameWidth/sourceWidth,frameHeight/sourceHeight);
  const zoom=style.zoom/100;
  const width=(style.fit==='stretch'?frameWidth:sourceWidth*ratio)*zoom;
  const height=(style.fit==='stretch'?frameHeight:sourceHeight*ratio)*zoom;
  return {width,height,left:(frameWidth-width)*style.focalX/100,top:(frameHeight-height)*style.focalY/100};
}

export type BannerTypography = { font: BannerFont; fontSize: number; fontWeight: number; tracking: number; leading: number;
  textOpacity?: number; italic: boolean; casing: 'none'|'uppercase'|'lowercase'; wrap: boolean; outline: number; outlineColor: string;
  shadowColor: string; shadowOpacity: number; shadowX: number; shadowY: number; shadowBlur: number };
export const photoDefaults: PhotoStyle = {fit:'cover',zoom:100,focalX:50,focalY:50,radius:0,opacity:100,borderWidth:0,borderColor:'#ffffff',rotation:0};
export const bannerTextDefaults: BannerTypography = {font:'sans',fontSize:38,fontWeight:600,tracking:0,leading:110,italic:false,casing:'none',
  wrap:true,textOpacity:100,outline:0,outlineColor:'#000000',shadowColor:'#000000',shadowOpacity:0,shadowX:0,shadowY:2,shadowBlur:2};
export function bannerScriptNamePairing() {
  return {
    title:'{member.name}',subtitle:'{event.title}',textOrder:'subtitle-first' as const,textGap:4,
    titleStyle:{...bannerTextDefaults,font:'barlow',fontWeight:900,fontSize:80,casing:'uppercase',leading:95,tracking:1} satisfies BannerTypography,
    subtitleStyle:{...bannerTextDefaults,font:'greatvibes',fontWeight:400,fontSize:42,leading:120} satisfies BannerTypography,
  };
}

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
  const provided=value as Record<string,unknown>;
  const effects: Partial<BannerPhotoAdjustments> = {};
  for (const key of Object.keys(photoAdjustments) as Array<keyof BannerPhotoAdjustments>) {
    const amount = provided[key];
    if (amount === undefined) continue;
    const [min,max] = photoAdjustmentBounds[key];
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < min || amount > max) return null;
    effects[key] = amount;
  }
  Object.assign(base,effects);
  if (provided.borderOpacity !== undefined) {
    if (typeof provided.borderOpacity!=='number'||!Number.isInteger(provided.borderOpacity)||provided.borderOpacity<0||provided.borderOpacity>100)return null;
    base.borderOpacity=provided.borderOpacity;
  }
  if (provided.shadow !== undefined) {
    const shadow=fields(provided.shadow,photoShadowDefaults,photoShadowBounds,{});
    if(!shadow)return null;
    base.shadow=shadow;
  }
  const corners=(value as Record<string,unknown>).corners;
  if(corners===undefined)return base;
  if(!Array.isArray(corners)||corners.length!==4||corners.some(r=>!Number.isInteger(r)||r<0||r>600))return null;
  return {...base,corners:corners as NonNullable<PhotoStyle['corners']>};
}
// Share the canvas footprint between validation and rendering. Blur has a finite
// antialiasing margin, so the Worker does not touch every pixel for a small layer.
export function bannerShadowFootprint(style: PhotoStyle, x:number, y:number, w:number, h:number, clipW:number, clipH:number) {
  const shadow=style.shadow;
  if(!shadow?.opacity||!style.opacity||w<=0||h<=0)return null;
  const hw=w/2+shadow.spread, hh=h/2+shadow.spread;
  if(hw<=0||hh<=0)return null;
  const angle=style.rotation*Math.PI/180, cos=Math.cos(angle), sin=Math.sin(angle);
  const blurExtent=Math.max(0.5,shadow.blur*1.5);
  const cx=x+w/2+shadow.x,cy=y+h/2+shadow.y;
  const mx=Math.abs(cos)*hw+Math.abs(sin)*hh+blurExtent;
  const my=Math.abs(sin)*hw+Math.abs(cos)*hh+blurExtent;
  const left=Math.max(0,Math.floor(cx-mx)),right=Math.min(clipW,Math.ceil(cx+mx));
  const top=Math.max(0,Math.floor(cy-my)),bottom=Math.min(clipH,Math.ceil(cy+my));
  if (right<=left||bottom<=top)return null;
  return {shadow,hw,hh,cx,cy,cos,sin,blurExtent,left,right,top,bottom};
}
export function parseBannerBackground(value: unknown): BannerBackground | null {
  const photo=parseBannerPhoto(value);
  const b=value as Record<string,unknown> | null;
  if (!photo || typeof b?.assetId !== 'string' || !/^[a-zA-Z0-9_-]{1,96}$/.test(b.assetId)) return null;
  const style=fields(value,{overlayColor:'#000000',overlayOpacity:0},{overlayOpacity:[0,100]},{});
  return style ? {...photo,...style,assetId:b.assetId} : null;
}
export const parseBannerTypography = (value: unknown) => fields(value,bannerTextDefaults,
  {fontSize:[6,bannerTextSizeMax],fontWeight:[100,900],textOpacity:[0,100],tracking:[-4,30],leading:[70,220],outline:[0,5],shadowOpacity:[0,100],shadowX:[-30,30],shadowY:[-30,30],shadowBlur:[0,8]},
  {font:bannerFontValues,casing:['none','uppercase','lowercase']});

export const bannerVariableAliases:Readonly<Record<string,string>> = {
  user:'member.mention', 'user.mention':'member.mention', 'user.username':'member.username', 'user.id':'member.id',
  'user.name':'member.name', 'user.displayname':'member.name',
  member:'member.mention', server:'server.name',
  'guild.name':'server.name', 'guild.id':'server.id', 'guild.members':'server.members', 'guild.boosts':'server.boosts',
  membercount:'server.members', 'membercount.count':'server.members', 'membercount.ordinal':'server.members.ordinal',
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
