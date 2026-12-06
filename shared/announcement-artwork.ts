import { DISCORD_IS_COMPONENTS_V2_FLAG, DISCORD_LIMITS, type EmbedValidationResult } from './embed-validation';

export interface AnnouncementArtworkSettings {
  format?: 'webp' | 'png';
  width: number;
  height: number;
  layout: 'centered' | 'left' | 'right' | 'text-only';
  background: string;
  foreground: string;
  accent: string;
  gradientEnd?: string;
  gradientDirection?: 'down' | 'right' | 'diagonal';
  pattern?: 'dots' | 'grid' | 'diagonal';
  patternColor?: string;
  patternSpacing?: number;
  patternOpacity?: number;
  textAlign?: 'left' | 'center' | 'right';
  edge?: 'bottom' | 'top' | 'frame' | 'none';
  badge?: 'circle' | 'square' | 'hidden';
  placement?: 'above' | 'below';
  textSize?: 'small' | 'standard' | 'large';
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
  const { format, width, height, layout, background, foreground, accent, gradientEnd, gradientDirection, pattern, patternColor, patternSpacing, patternOpacity, textAlign, edge, badge, placement, textSize, title, subtitle } = input as Record<string, unknown>;
  if (typeof width !== 'number' || !Number.isInteger(width) || width < 320 || width > 1200 ||
      typeof height !== 'number' || !Number.isInteger(height) || height < 180 || height > 600 ||
      width * height > 480_000 ||
      (layout !== 'centered' && layout !== 'left' && layout !== 'right' && layout !== 'text-only') ||
      (format !== undefined && format !== 'webp' && format !== 'png') ||
      !isHexColor(background) || !isHexColor(foreground) || !isHexColor(accent)) return null;
  if ((gradientEnd !== undefined && !isHexColor(gradientEnd)) ||
      (gradientDirection !== undefined && gradientDirection !== 'down' && gradientDirection !== 'right' && gradientDirection !== 'diagonal') ||
      (pattern !== undefined && pattern !== 'dots' && pattern !== 'grid' && pattern !== 'diagonal') ||
      (patternColor !== undefined && !isHexColor(patternColor)) ||
      (patternSpacing !== undefined && (typeof patternSpacing !== 'number' || !Number.isInteger(patternSpacing) || patternSpacing < 12 || patternSpacing > 80)) ||
      (patternOpacity !== undefined && (typeof patternOpacity !== 'number' || !Number.isInteger(patternOpacity) || patternOpacity < 5 || patternOpacity > 60)) ||
      (textAlign !== undefined && textAlign !== 'left' && textAlign !== 'center' && textAlign !== 'right') ||
      (edge !== undefined && edge !== 'bottom' && edge !== 'top' && edge !== 'frame' && edge !== 'none') ||
      (badge !== undefined && badge !== 'circle' && badge !== 'square' && badge !== 'hidden') ||
      (placement !== undefined && placement !== 'above' && placement !== 'below') ||
      (textSize !== undefined && textSize !== 'small' && textSize !== 'standard' && textSize !== 'large') ||
      !validLine(title) || !validLine(subtitle)) return null;
  return { format: format === 'png' ? 'png' : 'webp', width, height, layout, background, foreground, accent,
    ...(gradientEnd === undefined ? {} : { gradientEnd }), ...(edge === undefined ? {} : { edge }),
    ...(gradientDirection === undefined ? {} : { gradientDirection }), ...(pattern === undefined ? {} : { pattern }),
    ...(patternColor === undefined ? {} : { patternColor }), ...(patternSpacing === undefined ? {} : { patternSpacing }),
    ...(patternOpacity === undefined ? {} : { patternOpacity }), ...(textAlign === undefined ? {} : { textAlign }),
    ...(badge === undefined ? {} : { badge }), ...(placement === undefined ? {} : { placement }), ...(textSize === undefined ? {} : { textSize }),
    ...(title === undefined ? {} : { title }), ...(subtitle === undefined ? {} : { subtitle }) };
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

const cardTokenPattern = /\{(?:member\.name|server\.name|event\.title)\}/g;

function validLine(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === 'string' && value.length <= 120 &&
    !/[{}]/.test(value.replace(cardTokenPattern, '')));
}

export function resolveAnnouncementArtworkText(card: AnnouncementArtworkSettings,
  data: { member?: string; server: string; rule: string }) {
  const substitute = (line: string) => line.replace(cardTokenPattern, token =>
    token === '{member.name}' ? data.member ?? 'Member' : token === '{server.name}' ? data.server : data.rule);
  return {
    title: card.title === undefined ? data.rule : substitute(card.title),
    subtitle: card.subtitle === undefined ? [data.member, data.server].filter(Boolean).join(' / ') : substitute(card.subtitle),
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
  if (payload.flags !== DISCORD_IS_COMPONENTS_V2_FLAG || !Array.isArray(payload.components)) return payload;
  const gallery = { type: 12, items: [{ media: { url: 'attachment://' + filename } }] };
  return { ...payload, components: placement === 'above' ? [gallery, ...payload.components] : [...payload.components, gallery] };
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

