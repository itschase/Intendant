import { bannerVariableChoices, bannerVariableAliases, bannerTextDefaults, parseBannerPhoto, parseBannerTypography, photoDefaults, type PhotoStyle, type BannerTypography } from './announcement-design';
export const announcementLayerMax = 56;
export const announcementLayerPaintBudget = 14_000; // 140% of a canvas, measured in square percentage points.
const tokenPattern = /\{([a-z.]+)\}/g;
const bannerTokens = new Set<string>(bannerVariableChoices.map(([key]) => key));
const artKey=(key:string)=>key==='user'||key==='user.mention'?'member.name':Object.hasOwn(bannerVariableAliases,key)?bannerVariableAliases[key]:key;

export type ArtworkVariables = { member?: string; server: string; rule: string; values?: Record<string,string> };
export type ArtworkLayer = {
  kind: 'rectangle' | 'ellipse' | 'text' | 'initials' | 'avatar' | 'image' | 'diamond' | 'triangle';
  x: number; y: number; width: number; height: number;
  color: string; opacity: number;
  text?: string;
  align?: 'left' | 'center' | 'right';
  size?: number;
  photo?: PhotoStyle;
  typography?: BannerTypography;
  radius?: number;
  assetId?: string;
  locked?: boolean;
};

const bounded = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;

export function validArtworkLine(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 600 && !/[{}]/.test(value.replace(tokenPattern, (whole, key:string) => bannerTokens.has(artKey(key)) ? '' : whole));
}

export function substituteArtworkVariables(line: string, variables: ArtworkVariables) {
  return line.replace(tokenPattern, (token, source:string) => {
    const key=artKey(source);
    return !bannerTokens.has(key) ? token : variables.values?.[key] ?? (key === 'member.name' || key === 'member.username'
      ? variables.member ?? 'Member' : key === 'server.name' ? variables.server : key === 'event.title' ? variables.rule : '');
  });
}

export function parseArtworkLayers(input: unknown): ArtworkLayer[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > announcementLayerMax) return null;
  const layers: ArtworkLayer[] = [];
  let paintedArea = 0;
  let textArea = 0;
  const imageAssets = new Set<string>();
  for (const value of input) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const { kind, x, y, width, height, color, opacity, text, align, size, photo, typography, radius, assetId, locked } = value as Record<string, unknown>;
    if ((kind !== 'rectangle' && kind !== 'ellipse' && kind !== 'text' && kind !== 'initials' && kind !== 'avatar' && kind !== 'image' && kind !== 'diamond' && kind !== 'triangle') ||
        !bounded(x, 0, 99) || !bounded(y, 0, 99) || !bounded(width, 1, 100 - x) || !bounded(height, 1, 100 - y) ||
        !bounded(opacity, 5, 100) || typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return null;
    if ((kind === 'text' && !validArtworkLine(text)) || (text !== undefined && !validArtworkLine(text)) ||
        (align !== undefined && align !== 'left' && align !== 'center' && align !== 'right') ||
        (size !== undefined && !bounded(size, 10, 100))) return null;
    if (kind==='rectangle'||kind==='ellipse'||kind==='triangle'||kind==='diamond'||kind==='avatar'||kind==='image')paintedArea+=width*height;
    if(locked!==undefined&&typeof locked!=='boolean')return null;
    if(kind==='text'||kind==='initials')textArea+=width*height;
    if(kind==='image'){
      if(typeof assetId!=='string'||!/^[A-Za-z0-9_-]{1,96}$/.test(assetId))return null;
      if(assetId)imageAssets.add(assetId);
    }
    const parsedPhoto=photo === undefined ? null : parseBannerPhoto(photo);
    const parsedTypography=typography === undefined ? null : parseBannerTypography(typography);
    if ((photo !== undefined && !parsedPhoto) || (typography !== undefined && !parsedTypography) ||
        (radius !== undefined && !bounded(radius,0,600))) return null;
    layers.push({ kind, x, y, width, height, color, opacity, ...(text === undefined ? {} : { text }),
      ...(align === undefined ? {} : { align }), ...(size === undefined ? {} : { size }), ...(radius === undefined ? {} : {radius}), ...(parsedPhoto ? {photo:parsedPhoto}:{}), ...(parsedTypography ? {typography:parsedTypography}:{}), ...(kind==='image' ? {assetId:assetId as string}:{}), ...(locked===undefined?{}:{locked}) });
  }
  return paintedArea <= announcementLayerPaintBudget && textArea <= 24_000 && imageAssets.size<=3 ? layers : null;
}

export function newArtworkLayer(kind: ArtworkLayer['kind'], foreground: string, accent: string): ArtworkLayer {
  const common = { x: 15, y: 30, width: 70, height: 30, opacity: 100 };
  if (kind === 'text') return { ...common, kind, color: foreground, align: 'center', size: 70, text: '{event.title}', typography: bannerTextDefaults };
  if (kind === 'image') return {...common,kind,color:accent,photo:photoDefaults,assetId:''};
  if (kind === 'avatar') return { ...common, kind, x:5,y:24,width:20,height:52,color:accent,photo:{...photoDefaults,radius:100} };
  if (kind === 'initials') return { ...common, kind, x: 3, y: 26, width: 22, height: 48, color: foreground, align: 'center', size: 60 };
  return { ...common, kind, color: accent, opacity: 80 };
}

export function starterArtworkLayers(foreground: string, accent: string): ArtworkLayer[] {
  return [
    { ...newArtworkLayer('ellipse', foreground, accent), x: 5, y: 24, width: 20, height: 52, opacity: 100 },
    newArtworkLayer('avatar', foreground, accent),
    { ...newArtworkLayer('text', foreground, accent), x: 28, y: 20, width: 67, height: 30, align: 'left' },
    { ...newArtworkLayer('text', foreground, accent), x: 28, y: 55, width: 67, height: 25, align: 'left',
      text: '{member.name} / {server.name}', size: 50, typography: {...bannerTextDefaults,fontSize:24,fontWeight:400} },
  ];
}
