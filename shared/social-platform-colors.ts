const platformColors: Record<string, string> = {
  youtube: '#FF0033',
  twitch: '#9146FF',
  kick: '#53FC18',
  instagram: '#E1306C',
  facebook: '#1877F2',
  x: '#52525B',
  snapchat: '#FFFC00',
  tiktok: '#25F4EE',
  bluesky: '#1185FE',
  rss: '#F59E0B',
  github: '#6E7681',
};

export function socialPlatformColor(platform: string): string {
  const name = platform.trim().toLowerCase();
  return Object.hasOwn(platformColors, name) ? platformColors[name] : '#52525B';
}
