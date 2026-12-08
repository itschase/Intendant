import type { GuildMediaAsset } from '../../shared/types';

export const ARTWORK_WIDTH = 1200;
export const ARTWORK_HEIGHT = 675;
export const ARTWORK_MAX_BYTES = 512 * 1024;

export interface ArtworkLogo {
  id: string;
  name: string;
  image: ImageBitmap;
  x: number;
  y: number;
  size: number;
  opacity: number;
  tint: string | null;
  glow: number;
  glowColor: string;
}

export function artworkPercent(value: number, extent: number) {
  return Math.round(Math.max(0, Math.min(100, extent > 0 ? value / extent * 100 : 0)));
}

export function coverCrop(width: number, height: number, targetWidth: number, targetHeight: number) {
  const ratio = Math.max(targetWidth / width, targetHeight / height);
  const w = targetWidth / ratio, h = targetHeight / ratio;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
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

export function drawArtwork(canvas: HTMLCanvasElement, image: ImageBitmap | null, logos: ArtworkLogo[]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = canvas.width, height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  if (image) {
    const crop = coverCrop(image.width, image.height, width, height);
    ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, width, height);
  }
  for (const logo of logos) {
    const scale = Math.min(width * logo.size / 100 / logo.image.width, height * .55 / logo.image.height);
    const w = Math.max(1, Math.round(logo.image.width * scale));
    const h = Math.max(1, Math.round(logo.image.height * scale));
    let source: CanvasImageSource = logo.image;
    if (logo.tint) {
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
    ctx.drawImage(source, x, y, w, h);
    ctx.restore();
  }
}

export async function exportArtwork(image: ImageBitmap, logos: ArtworkLogo[]) {
  const canvas = document.createElement('canvas');
  for (const width of [ARTWORK_WIDTH, 1024, 896]) {
    canvas.width = width;
    canvas.height = Math.round(width * ARTWORK_HEIGHT / ARTWORK_WIDTH);
    drawArtwork(canvas, image, logos);
    for (const quality of [.96, .9, .82]) {
      const file = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
      if (file?.type !== 'image/webp') throw new Error('This browser cannot export WebP. Try Chrome or Edge.');
      if (file.size <= ARTWORK_MAX_BYTES) return file;
    }
  }
  throw new Error('This artwork is too detailed to save. Try a smaller background.');
}

export function artworkDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read the artwork.'));
    reader.onerror = () => reject(new Error('Could not read the artwork.'));
    reader.readAsDataURL(blob);
  });
}

export async function putCreatorCover(guildId: string, csrfToken: string, name: string, blob: Blob) {
  const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/media', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ name, kind: 'banner', sourceType: 'generated_card', dataUri: await artworkDataUri(blob) }),
  });
  const result = await response.json().catch(() => null) as { asset?: GuildMediaAsset; error?: string } | null;
  if (!response.ok || !result?.asset?.discordFetchUrl) {
    throw new Error(typeof result?.error === 'string' ? result.error : 'Could not save this cover. Your existing cover has not changed.');
  }
  return result.asset.discordFetchUrl;
}
