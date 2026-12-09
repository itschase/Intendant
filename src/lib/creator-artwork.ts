import { creatorBrandAssetPath } from '../../shared/creator-brand';
import type { GuildMediaAsset } from '../../shared/types';
import { platformArtworkMarks, type PlatformArtworkMark } from './creator-artwork-marks';

export const ARTWORK_WIDTH = 1200;
export const ARTWORK_HEIGHT = 675;
export const ARTWORK_MAX_BYTES = 512 * 1024;

export interface ArtworkLogo {
  id: string;
  name: string;
  image?: ImageBitmap;
  mark?: PlatformArtworkMark;
  x: number;
  y: number;
  size: number;
  opacity: number;
  tint: string | null;
  glow: number;
  glowColor: string;
  variant?: 'icon' | 'badge' | 'label';
  officialVariant?: string;
}

export type ArtworkLogoStyle = Pick<ArtworkLogo, 'x' | 'y' | 'size' | 'opacity' | 'tint' | 'glow' | 'glowColor'>;

function logoStyleKey(scope: string) { return 'intendant.cover-logo-style:' + scope; }
const styleColor = /^#[0-9a-f]{6}$/i;
export const MAX_ARTWORK_STYLE_CODE_LENGTH = 256;
const styleKeys = ['x', 'y', 'size', 'opacity', 'tint', 'glow', 'glowColor'] as const;

function normalizeArtworkStyle(value: unknown): ArtworkLogoStyle | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const { x, y, size, opacity, tint, glow, glowColor } = value as Record<string, unknown>;
  const bounded = (value: unknown, minimum: number, maximum: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum;
  if (!bounded(x, 0, 100) || !bounded(y, 0, 100) || !bounded(size, 5, 85) ||
    !bounded(opacity, 0, 100) || !bounded(glow, 0, 60) ||
    !(tint === null || typeof tint === 'string' && styleColor.test(tint)) ||
    typeof glowColor !== 'string' || !styleColor.test(glowColor)) return null;
  return { x, y, size, opacity, tint: tint?.toLowerCase() ?? null, glow, glowColor: glowColor.toLowerCase() };
}

export function encodeArtworkStyleCode(style: ArtworkLogoStyle): string {
  const validated = normalizeArtworkStyle(style);
  if (!validated) throw new Error('This logo style could not be copied.');
  return JSON.stringify({ v: 1, ...validated });
}

export function decodeArtworkStyleCode(code: string): ArtworkLogoStyle | null {
  if (!code || code.length > MAX_ARTWORK_STYLE_CODE_LENGTH) return null;
  try {
    const value: unknown = JSON.parse(code);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    if (!('v' in value) || value.v !== 1) return null;
    const keys = Object.keys(value);
    if (keys.length !== styleKeys.length + 1 || !styleKeys.every(key => Object.hasOwn(value, key))) return null;
    return normalizeArtworkStyle(value);
  } catch { return null; }
}

export function readArtworkStyle(scope: string): ArtworkLogoStyle | null {
  try {
    return normalizeArtworkStyle(JSON.parse(localStorage.getItem(logoStyleKey(scope)) ?? 'null'));
  } catch { return null; }
}

export function saveArtworkStyle(scope: string, style: ArtworkLogoStyle) {
  const validated = normalizeArtworkStyle(style);
  if (!validated) throw new Error('This logo style could not be saved.');
  localStorage.setItem(logoStyleKey(scope), JSON.stringify(validated));
}

export const logoStylePresets = {
  whiteGlow: { x: 85, y: 78, size: 23, opacity: 100, tint: '#ffffff', glow: 24, glowColor: '#ffffff' },
  platformColor: { x: 85, y: 78, size: 23, opacity: 100, tint: null, glow: 0, glowColor: '#ffffff' },
  centered: { x: 50, y: 50, size: 28, opacity: 100, tint: '#ffffff', glow: 0, glowColor: '#ffffff' },
} satisfies Record<string, ArtworkLogoStyle>;

export function makePlatformLogo(mark: PlatformArtworkMark): ArtworkLogo {
  return { id: 'platform-mark', mark, name: platformArtworkMarks[mark].label, officialVariant: platformArtworkMarks[mark].variants[0].id, ...logoStylePresets.platformColor };
}

export async function loadOfficialMark(mark: PlatformArtworkMark, id: string | undefined, signal: AbortSignal) {
  const choices = platformArtworkMarks[mark].variants;
  const asset = choices.find(option => option.id === id) ?? choices[0];
  const response = await fetch(creatorBrandAssetPath(asset.file), { signal, credentials: 'same-origin' });
  if (!response.ok) throw new Error('Official logo could not load.');
  const file = await response.blob();
  return createImageBitmap(file);
}

export function artworkPercent(value: number, extent: number) {
  return Math.round(Math.max(0, Math.min(100, extent > 0 ? value / extent * 100 : 0)));
}

export type ArtworkFraming = { zoom: number; x: number; y: number };
export const defaultArtworkFraming: ArtworkFraming = { zoom: 100, x: 50, y: 50 };
export function coverCrop(width: number, height: number, targetWidth: number, targetHeight: number, framing = defaultArtworkFraming) {
  const ratio = Math.max(targetWidth / width, targetHeight / height) * Math.max(1, Math.min(3, framing.zoom / 100));
  const w = targetWidth / ratio, h = targetHeight / ratio;
  return { x: (width - w) * artworkPercent(framing.x, 100) / 100,
    y: (height - h) * artworkPercent(framing.y, 100) / 100, w, h };
}

export async function loadArtworkFile(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG, or WebP under 12 MB.');
  }
  const source = await createImageBitmap(file).catch(() => { throw new Error('This image could not be opened.'); });
  if (source.width * source.height > 24_000_000) {
    source.close();
    throw new Error('Choose an image under 24 megapixels.');
  }
  return source;
}

export function drawArtwork(canvas: HTMLCanvasElement, image: ImageBitmap | null, logos: ArtworkLogo[], framing = defaultArtworkFraming) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = canvas.width, height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  if (image) {
    const crop = coverCrop(image.width, image.height, width, height, framing);
    ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, width, height);
  }
  for (const logo of logos) {
    if (!logo.image) continue;
    const sourceWidth = logo.image.width, sourceHeight = logo.image.height;
    const scale = Math.min(width * logo.size / 100 / sourceWidth, height * .55 / sourceHeight);
    const w = Math.max(1, Math.round(sourceWidth * scale));
    const h = Math.max(1, Math.round(sourceHeight * scale));
    let source: CanvasImageSource = logo.image;
    // Official files retain their exact colors and proportions.
    if (!logo.mark && logo.tint) {
      const tinted = document.createElement('canvas');
      tinted.width = w;
      tinted.height = h;
      const t = tinted.getContext('2d');
      if (t) {
        t.drawImage(logo.image, 0, 0, w, h);
        t.globalCompositeOperation = 'source-in';
        t.fillStyle = logo.tint;
        t.fillRect(0, 0, w, h);
        source = tinted;
      }
    }

    const x = Math.min(width - w, Math.max(0, width * logo.x / 100 - w / 2));
    const y = Math.min(height - h, Math.max(0, height * logo.y / 100 - h / 2));
    ctx.save();
    ctx.globalAlpha = logo.opacity / 100;
    if (logo.glow) {
      ctx.shadowColor = logo.glowColor;
      ctx.shadowBlur = logo.glow * width / ARTWORK_WIDTH;
    }
    if (source) ctx.drawImage(source, x, y, w, h);
    ctx.restore();
  }
}

export async function exportArtwork(image: ImageBitmap, logos: ArtworkLogo[], framing = defaultArtworkFraming) {
  const canvas = document.createElement('canvas');
  for (const width of [ARTWORK_WIDTH, 1024, 896]) {
    canvas.width = width;
    canvas.height = Math.round(width * ARTWORK_HEIGHT / ARTWORK_WIDTH);
    drawArtwork(canvas, image, logos, framing);
    for (const quality of [.96, .9, .82]) {
      const file = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
      if (file?.type !== 'image/webp') throw new Error('This browser cannot export WebP. Try Chrome or Edge.');
      if (file.size <= ARTWORK_MAX_BYTES) return file;
    }
  }
  throw new Error('This artwork is too detailed to save. Try a smaller background.');
}

export async function exportCreatorPreview(image: ImageBitmap, logos: ArtworkLogo[], framing = defaultArtworkFraming, square = false) {
  const canvas = document.createElement('canvas');
  const { encodeCreatorPreview } = await import('./creator-preview-encode');
  for (const width of square ? [384, 256] : [1200, 1024, 896, 768, 640]) {
    canvas.width = width;
    canvas.height = square ? width : Math.round(width * ARTWORK_HEIGHT / ARTWORK_WIDTH);
    drawArtwork(canvas, image, logos, framing);
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    const bytes = await encodeCreatorPreview(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (bytes.byteLength <= ARTWORK_MAX_BYTES) return new Blob([bytes], { type: 'image/webp' });
  }
  throw new Error('This image is too detailed for a lossless WebP. Try a tighter crop.');
}

/** Store only the transparent decoration, never the video's pixels, for reuse. */
export async function exportCreatorLogoOverlay(logos: ArtworkLogo[]): Promise<Blob> {
  if (!logos.some(logo => logo.image && logo.opacity > 0)) throw new Error('Add a visible logo to reuse.');
  const canvas = document.createElement('canvas');
  canvas.width = ARTWORK_WIDTH;
  canvas.height = ARTWORK_HEIGHT;
  drawArtwork(canvas, null, logos);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not render the logo layer.');
  const { encodeCreatorPreview } = await import('./creator-preview-encode');
  const bytes = await encodeCreatorPreview(ctx.getImageData(0, 0, canvas.width, canvas.height));
  if (bytes.byteLength > ARTWORK_MAX_BYTES) throw new Error('The reusable logo is too large. Try a smaller logo or less glow.');
  return new Blob([bytes], { type: 'image/webp' });
}

export function artworkDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read the artwork.'));
    reader.onerror = () => reject(new Error('Could not read the artwork.'));
    reader.readAsDataURL(blob);
  });
}

export async function putCreatorCover(guildId: string, csrfToken: string, name: string, blob: Blob, kind: GuildMediaAsset['kind'] = 'banner') {
  const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/media', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ name, kind, sourceType: 'generated_card', dataUri: await artworkDataUri(blob) }),
  });
  const result = await response.json().catch(() => null) as { asset?: GuildMediaAsset; error?: string } | null;
  if (!response.ok || !result?.asset?.discordFetchUrl) {
    throw new Error(typeof result?.error === 'string' ? result.error : 'Could not save the image. The existing image has not changed.');
  }
  return result.asset.discordFetchUrl;
}
