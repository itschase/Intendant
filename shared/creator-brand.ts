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
export const creatorBrandAssetPath = (file: string) => '/creator-brand/' + file;
