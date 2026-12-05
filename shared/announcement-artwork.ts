export interface AnnouncementArtworkSettings {
  format?: 'webp' | 'png';
  width: number;
  height: number;
  layout: 'centered' | 'left' | 'right' | 'text-only';
  background: string;
  foreground: string;
  accent: string;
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
  const { format, width, height, layout, background, foreground, accent } = input as Record<string, unknown>;
  if (typeof width !== 'number' || !Number.isInteger(width) || width < 320 || width > 1200 ||
      typeof height !== 'number' || !Number.isInteger(height) || height < 180 || height > 600 ||
      width * height > 480_000 ||
      (layout !== 'centered' && layout !== 'left' && layout !== 'right' && layout !== 'text-only') ||
      (format !== undefined && format !== 'webp' && format !== 'png') ||
      !isHexColor(background) || !isHexColor(foreground) || !isHexColor(accent)) return null;
  return { format: format === 'png' ? 'png' : 'webp', width, height, layout, background, foreground, accent };
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}
