import { creatorBrandAssets, type CreatorBrandFamily } from '../../shared/creator-brand';

export const platformArtworkMarks = creatorBrandAssets;
export type PlatformArtworkMark = CreatorBrandFamily;

export function detectArtworkMark(platform: string): PlatformArtworkMark | undefined {
  const key = platform.trim().toLowerCase();
  return Object.hasOwn(platformArtworkMarks, key) ? key as PlatformArtworkMark : undefined;
}
