import { bannerShadowFootprint, parseBannerBackground, parseBannerPhoto, parseBannerTypography, type BannerBackground, type PhotoStyle, type BannerTypography } from './announcement-design';
import { parseArtworkLayers, substituteArtworkVariables, validArtworkLine, type ArtworkLayer, type ArtworkVariables } from './announcement-layers';
import { DISCORD_IS_COMPONENTS_V2_FLAG, DISCORD_LIMITS, type EmbedValidationResult } from './embed-validation';

export type BannerCanvasFrame = {width:number;color:string;opacity:number};
export const canvasFrameDefaults:BannerCanvasFrame = {width:0,color:'#ffffff',opacity:100};
export const canvasFrameWidthMax=32;
export const announcementCanvasMaxWidth=1400;
export const announcementCanvasMaxPixels=600_000;
export const announcementTextOffsetMax=120;
function parseCanvasFrame(value:unknown):BannerCanvasFrame|null {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const {width=canvasFrameDefaults.width,color=canvasFrameDefaults.color,opacity=canvasFrameDefaults.opacity}=value as Record<string,unknown>;
  if(typeof width!=='number'||typeof opacity!=='number'||!numericOption(width,canvasFrameWidthMax)||!numericOption(opacity,100)||!isHexColor(color))return null;
  return {width,color,opacity};
}

export interface AnnouncementArtworkSettings {
  format?: 'webp' | 'png';
  width: number;
  height: number;
  layout: 'centered' | 'left' | 'right' | 'text-only';
  background: string;
  foreground: string;
  titleColor?: string;
  subtitleColor?: string;
  accent: string;
  accentOpacity?: number;
  textOrder?: 'title-first' | 'subtitle-first';
  verticalAlign?: 'top' | 'center' | 'bottom';
  textGap?: number;
  inset?: number;
  avatarScale?: number;
  avatarGap?: number;
  gradientEnd?: string;
  gradientDirection?: 'down' | 'right' | 'diagonal';
  pattern?: 'dots' | 'grid' | 'diagonal';
  patternColor?: string;
  patternSpacing?: number;
  patternOpacity?: number;
  textAlign?: 'left' | 'center' | 'right';
  edge?: 'bottom' | 'top' | 'frame' | 'none';
  badge?: 'circle' | 'square' | 'hidden';
  placement?: 'above' | 'below' | 'embed' | 'auto';
  sendWithoutArtworkOnFailure?: boolean;
  backgroundImage?: BannerBackground;
  avatar?: PhotoStyle;
  canvasRadius?: number;
  frame?: BannerCanvasFrame;
  titleStyle?: BannerTypography;
  subtitleStyle?: BannerTypography;
  titleOffsetX?: number;
  titleOffsetY?: number;
  subtitleOffsetX?: number;
  subtitleOffsetY?: number;
  textSize?: 'small' | 'standard' | 'large';
  layers?: ArtworkLayer[];
  title?: string;
  subtitle?: string;
}

export const defaultAnnouncementArtwork: AnnouncementArtworkSettings = {
  format: 'webp',
  width: 720,
  height: 320,
  layout: 'left',
  background: '#20232b',
  foreground: '#f6f7fb',
  accent: '#3f5678',
};

export function parseAnnouncementArtwork(input: unknown): AnnouncementArtworkSettings | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { format, width, height, layout, background, foreground, titleColor, subtitleColor, accent, accentOpacity, textOrder, verticalAlign, textGap, inset, avatarScale, avatarGap, gradientEnd, gradientDirection, pattern, patternColor, patternSpacing, patternOpacity, textAlign, edge, badge, placement, sendWithoutArtworkOnFailure, textSize, layers, title, subtitle, backgroundImage, avatar, canvasRadius, frame, titleStyle, subtitleStyle, titleOffsetX, titleOffsetY, subtitleOffsetX, subtitleOffsetY } = input as Record<string, unknown>;
  if (typeof width !== 'number' || !Number.isInteger(width) || width < 320 || width > announcementCanvasMaxWidth ||
      typeof height !== 'number' || !Number.isInteger(height) || height < 180 || height > 600 ||
      width * height > announcementCanvasMaxPixels ||
      (layout !== 'centered' && layout !== 'left' && layout !== 'right' && layout !== 'text-only') ||
      (format !== undefined && format !== 'webp' && format !== 'png') ||
      !isHexColor(background) || !isHexColor(foreground) || !isHexColor(accent) ||
      (titleColor!==undefined&&!isHexColor(titleColor)) || (subtitleColor!==undefined&&!isHexColor(subtitleColor))) return null;
  if ((gradientEnd !== undefined && !isHexColor(gradientEnd)) ||
      (gradientDirection !== undefined && gradientDirection !== 'down' && gradientDirection !== 'right' && gradientDirection !== 'diagonal') ||
      (pattern !== undefined && pattern !== 'dots' && pattern !== 'grid' && pattern !== 'diagonal') ||
      (patternColor !== undefined && !isHexColor(patternColor)) ||
      (patternSpacing !== undefined && (typeof patternSpacing !== 'number' || !Number.isInteger(patternSpacing) || patternSpacing < 12 || patternSpacing > 80)) ||
      (patternOpacity !== undefined && (typeof patternOpacity !== 'number' || !Number.isInteger(patternOpacity) || patternOpacity < 5 || patternOpacity > 60)) ||
      (textAlign !== undefined && textAlign !== 'left' && textAlign !== 'center' && textAlign !== 'right') ||
      (edge !== undefined && edge !== 'bottom' && edge !== 'top' && edge !== 'frame' && edge !== 'none') ||
      (badge !== undefined && badge !== 'circle' && badge !== 'square' && badge !== 'hidden') ||
      (placement !== undefined && placement !== 'above' && placement !== 'below' && placement !== 'embed' && placement !== 'auto') ||
      (textSize !== undefined && textSize !== 'small' && textSize !== 'standard' && textSize !== 'large') ||
      (title !== undefined && (!validArtworkLine(title) || title.length > 120)) || (subtitle !== undefined && (!validArtworkLine(subtitle) || subtitle.length > 120))) return null;
  if (sendWithoutArtworkOnFailure !== undefined && typeof sendWithoutArtworkOnFailure !== 'boolean') return null;
  if (!textOffsetOption(titleOffsetX) || !textOffsetOption(titleOffsetY) ||
      !textOffsetOption(subtitleOffsetX) || !textOffsetOption(subtitleOffsetY)) return null;
  if (!numericOption(accentOpacity,100) || !numericOption(textGap,48) || !numericOption(inset,64) || !numericOption(avatarGap,64) ||
      (avatarScale!==undefined && (typeof avatarScale!=='number' || !Number.isInteger(avatarScale) || avatarScale<50 || avatarScale>170)) ||
      (textOrder!==undefined && textOrder!=='title-first' && textOrder!=='subtitle-first') ||
      (verticalAlign!==undefined && verticalAlign!=='top' && verticalAlign!=='center' && verticalAlign!=='bottom')) return null;
  const canvasFrame=frame===undefined?null:parseCanvasFrame(frame);
  if(frame!==undefined&&!canvasFrame)return null;
  const bg=backgroundImage === undefined ? null : parseBannerBackground(backgroundImage);
  const photo=avatar === undefined ? null : parseBannerPhoto(avatar);
  const titleTypography=titleStyle === undefined ? null : parseBannerTypography(titleStyle);
  const subtitleTypography=subtitleStyle === undefined ? null : parseBannerTypography(subtitleStyle);
  if ((backgroundImage !== undefined && !bg) || (avatar !== undefined && !photo) ||
      (titleStyle !== undefined && !titleTypography) || (subtitleStyle !== undefined && !subtitleTypography) ||
      (canvasRadius !== undefined && (typeof canvasRadius !== 'number' || !Number.isInteger(canvasRadius) || canvasRadius < 0 || canvasRadius > 300))) return null;
  const custom = layers === undefined ? null : parseArtworkLayers(layers);
  if (layers !== undefined && !custom) return null;
  const settings:AnnouncementArtworkSettings = { format: 'webp', width, height, layout, background, foreground, accent,
    ...(titleColor===undefined?{}:{titleColor}), ...(subtitleColor===undefined?{}:{subtitleColor}),
    ...(accentOpacity===undefined ? {} : {accentOpacity}), ...(textGap===undefined ? {} : {textGap}),
    ...(inset===undefined ? {} : {inset}), ...(avatarScale===undefined ? {} : {avatarScale}), ...(avatarGap===undefined ? {} : {avatarGap}), ...(textOrder===undefined ? {} : {textOrder}), ...(verticalAlign===undefined ? {} : {verticalAlign}),
    ...(gradientEnd === undefined ? {} : { gradientEnd }), ...(edge === undefined ? {} : { edge }),
    ...(gradientDirection === undefined ? {} : { gradientDirection }), ...(pattern === undefined ? {} : { pattern }),
    ...(patternColor === undefined ? {} : { patternColor }), ...(patternSpacing === undefined ? {} : { patternSpacing }),
    ...(patternOpacity === undefined ? {} : { patternOpacity }), ...(textAlign === undefined ? {} : { textAlign }),
    ...(badge === undefined ? {} : { badge }), ...(placement === undefined ? {} : { placement }), ...(textSize === undefined ? {} : { textSize }),
    ...(sendWithoutArtworkOnFailure===true ? {sendWithoutArtworkOnFailure:true} : {}),
    ...(titleOffsetX ? {titleOffsetX} : {}), ...(titleOffsetY ? {titleOffsetY} : {}),
    ...(subtitleOffsetX ? {subtitleOffsetX} : {}), ...(subtitleOffsetY ? {subtitleOffsetY} : {}),
    ...(custom ? { layers: custom } : {}), ...(bg ? {backgroundImage:bg}:{}), ...(photo ? {avatar:photo}:{}),
    ...(canvasRadius === undefined ? {} : {canvasRadius}), ...(canvasFrame?{frame:canvasFrame}:{}), ...(titleTypography ? {titleStyle:titleTypography}:{}), ...(subtitleTypography ? {subtitleStyle:subtitleTypography}:{}), ...(title === undefined ? {} : { title }), ...(subtitle === undefined ? {} : { subtitle }) };
  return estimatedPhotoShadowPixels(settings)<=allowanceForPhotoShadows(settings) ? settings : null;
}

// A fixed budget caps the amount of compositing even with dozens of tiny
// layers whose maximum blur would otherwise dominate the base paint budget.
export function allowanceForPhotoShadows(card:AnnouncementArtworkSettings) { return Math.max(360_000,2*card.width*card.height); }
export function estimatedPhotoShadowPixels(card:AnnouncementArtworkSettings) {
  const {width,height}=card;
  const area=(style:PhotoStyle|undefined,x:number,y:number,w:number,h:number)=>{
    if(!style)return 0;
    const footprint=bannerShadowFootprint(style,x,y,w,h,width,height);
    return footprint?(footprint.right-footprint.left)*(footprint.bottom-footprint.top):0;
  };
  let pixels=area(card.backgroundImage,0,0,width,height);
  if(card.layers){
    for(const layer of card.layers){
      if(layer.kind!=='avatar'&&layer.kind!=='image')continue;
      const x=Math.round(width*layer.x/100), y=Math.round(height*layer.y/100);
      const w=Math.round(width*(layer.x+layer.width)/100)-x,h=Math.round(height*(layer.y+layer.height)/100)-y;
      pixels+=area(layer.photo,x,y,w,h);
    }
  }else if(card.layout!=='text-only'&&card.badge!=='hidden'){
    const {radius}=announcementPresetAvatarGeometry(card);
    // Positioning depends on rendered text. Measure at the middle for a
    // conservative upper bound on clipped pixels.
    pixels+=area(card.avatar,width/2-radius,height/2-radius,radius*2,radius*2);
  }
  return pixels;
}

export function announcementPresetAvatarGeometry(card:AnnouncementArtworkSettings) {
  const padding=Math.min(Math.floor(card.width/5),card.inset??Math.max(18,Math.floor(card.width/20)));
  const defaultRadius=Math.min(card.height*(card.layout==='centered'?.15:.25),card.width*.12);
  const radius=Math.max(1,Math.floor(Math.min(defaultRadius*(card.avatarScale??100)/100,card.width*.22,(card.width-padding*2)*.25)));
  return {padding,radius};
}

export function announcementPresetTextColor(card:Pick<AnnouncementArtworkSettings,'titleColor'|'subtitleColor'|'foreground'>,line:'title'|'subtitle') {
  return (line==='title'?card.titleColor:card.subtitleColor)??card.foreground;
}

export function announcementTextAlignment(card: AnnouncementArtworkSettings) {
  const side = card.badge !== 'hidden' && (card.layout === 'left' || card.layout === 'right');
  return card.textAlign ?? (side ? 'left' : 'center');
}

export function announcementBackgroundPreview(card: AnnouncementArtworkSettings): {
  backgroundColor: string; backgroundImage?: string; backgroundSize?: string;
} {
  const layers: string[] = [];
  const sizes: string[] = [];
  if (card.pattern) {
    const alpha = Math.round((card.patternOpacity ?? 20) * 2.55).toString(16).padStart(2, '0');
    const ink = (card.patternColor ?? card.accent) + alpha;
    const spacing = card.patternSpacing ?? 24;
    const tile = spacing + 'px ' + spacing + 'px';
    if (card.pattern === 'dots') {
      layers.push('radial-gradient(circle at 2px 2px,' + ink + ' 1.5px,transparent 2px)');
      sizes.push(tile);
    } else if (card.pattern === 'grid') {
      // One SVG-free tile intersection, without doubling opacity where strokes cross.
      layers.push('conic-gradient(from 90deg at 1px 1px,transparent 25%,' + ink + ' 0)');
      sizes.push(tile);
    } else {
      const interval = (spacing / Math.SQRT2).toFixed(2);
      layers.push('repeating-linear-gradient(135deg,' + ink + ' 0 1px,transparent 1px ' + interval + 'px)');
      sizes.push('auto');
    }
  }
  if (card.gradientEnd) {
    const direction = card.gradientDirection === 'right' ? 'to right' :
      card.gradientDirection === 'diagonal' ? 'to bottom right' : 'to bottom';
    layers.push('linear-gradient(' + direction + ',' + card.background + ',' + card.gradientEnd + ')');
    sizes.push('auto');
  }
  return { backgroundColor: card.background, ...(layers.length ? { backgroundImage: layers.join(','), backgroundSize: sizes.join(',') } : {}) };
}

export function resolveAnnouncementArtworkText(card: AnnouncementArtworkSettings, data: ArtworkVariables) {
  return {
    title: card.title === undefined ? data.rule : substituteArtworkVariables(card.title, data),
    subtitle: card.subtitle === undefined ? [data.member, data.server].filter(Boolean).join(' / ') :
      substituteArtworkVariables(card.subtitle, data),
  };
}

/** Generated artwork occupies one additional top-level Media Gallery in V2. */
export function announcementMessageIssue(message: EmbedValidationResult, artwork: boolean) {
  if (!message.valid) return 'The published revision is not valid for this announcement.';
  if (message.stats.attachmentCount > 0) return 'Use a revision without studio uploads. Generated announcement cards are uploaded separately.';
  if (artwork && message.discordPayload.flags === DISCORD_IS_COMPONENTS_V2_FLAG &&
      message.stats.componentCount >= DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX) {
    return 'Remove one component from this revision to make room for the generated card.';
  }
  return null;
}

export function announcementArtworkPayload(message: EmbedValidationResult, filename: string,
  placement?: AnnouncementArtworkSettings['placement']): Record<string, unknown> {
  if (announcementMessageIssue(message, true)) throw new Error('This message cannot include a generated card.');
  const payload = message.discordPayload;
  if (payload.flags !== DISCORD_IS_COMPONENTS_V2_FLAG || !Array.isArray(payload.components)) {
    const embeds = Array.isArray(payload.embeds) ? payload.embeds : [];
    if (placement !== 'embed' && (placement !== 'auto' || !embeds.length)) return payload;
    const image = {url:'attachment://'+filename};
    return {...payload, embeds: embeds.length ? [{...embeds[0],image},...embeds.slice(1)] : [{image}]};
  }
  const gallery = { type: 12, items: [{ media: { url: 'attachment://' + filename } }] };
  return { ...payload, components: placement === 'above' ? [gallery, ...payload.components] : [...payload.components, gallery] };
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}


function textOffsetOption(value:unknown):value is number|undefined {
  return value===undefined || (typeof value==='number' && Number.isInteger(value) && Math.abs(value)<=announcementTextOffsetMax);
}

function numericOption(value:unknown,max:number):value is number|undefined {
  return value===undefined || (typeof value==='number' && Number.isInteger(value) && value>=0 && value<=max);
}
