import type { BannerProfile } from './announcement-profile';

export const announcementPreviewCases = {
  standard: 'Standard sample',
  'long-nickname': 'Long nickname',
  'missing-avatar': 'Missing avatar',
  'large-count': 'Large member count',
} as const;
export type AnnouncementPreviewCase = keyof typeof announcementPreviewCases;

export function isAnnouncementPreviewCase(value: unknown): value is AnnouncementPreviewCase {
  return typeof value === 'string' && Object.hasOwn(announcementPreviewCases, value);
}

export function announcementPreviewSample(scenario: AnnouncementPreviewCase, profile: BannerProfile) {
  return {
    profile: scenario === 'long-nickname'
      ? { ...profile, displayName: 'Aster Lin the Unreasonably Long Display Name from the North' } : profile,
    members: scenario === 'large-count' ? 999999 : 125,
    boosts: scenario === 'large-count' ? 12345 : 8,
    missingAvatar: scenario === 'missing-avatar',
  };
}
