/** Stock assets from the official brand kits. See docs/creator-hub.md. */
export const creatorBrandAssets = {
  youtube: {
    label: 'YouTube',
    variants: [
      { id: 'red', label: 'Red play icon', file: 'youtube-red.png' },
      { id: 'white', label: 'White play icon', file: 'youtube-white.png' },
      { id: 'wordmark', label: 'Red and white wordmark', file: 'youtube-wordmark.png' },
    ],
  },
  twitch: {
    label: 'Twitch',
    variants: [
      { id: 'purple', label: 'Purple Glitch', file: 'twitch-purple.png' },
      { id: 'white', label: 'White Glitch', file: 'twitch-white.png' },
      { id: 'wordmark', label: 'White extruded wordmark', file: 'twitch-wordmark.png' },
    ],
  },
  kick: {
    label: 'Kick',
    variants: [
      { id: 'green', label: 'Green wordmark', file: 'kick-green.png' },
      { id: 'white', label: 'White wordmark', file: 'kick-white.png' },
    ],
  },
  instagram: {
    label: 'Instagram',
    variants: [
      { id: 'gradient', label: 'Gradient glyph', file: 'instagram-gradient.png' },
      { id: 'white', label: 'White glyph', file: 'instagram-white.png' },
      { id: 'black', label: 'Black glyph', file: 'instagram-black.png' },
    ],
  },
} as const;

export type CreatorBrandFamily = keyof typeof creatorBrandAssets;
export type CreatorBrandPlacement = 'above' | 'below';
export type CreatorPostBrand = { variant: string; placement: CreatorBrandPlacement };
export const creatorBrandAssetPath = (file: string) => '/creator-brand/' + file;

// A published Discord message needs absolute public URLs, including when built by a cron tick.
const publicAssetOrigin = 'https://intendant.itschase.workers.dev';
export const creatorBrandAssetUrl = (file: string) => publicAssetOrigin + creatorBrandAssetPath(file);

export function findCreatorBrand(platform: string) {
  const family = platform.trim().toLowerCase();
  return Object.hasOwn(creatorBrandAssets, family) ? creatorBrandAssets[family as CreatorBrandFamily] : undefined;
}

export function parseCreatorPostBrand(platform: string, input: unknown): CreatorPostBrand | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const { placement, variant } = input as Record<string, unknown>;
  if ((placement !== 'above' && placement !== 'below') || typeof variant !== 'string' ||
      !findCreatorBrand(platform)?.variants.some(option => option.id === variant)) return undefined;
  return { placement, variant };
}
