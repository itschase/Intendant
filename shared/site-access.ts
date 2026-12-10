export type SiteAccessState =
  | 'signed_out'
  | 'unapplied'
  | 'pending'
  | 'approved'
  | 'denied'
  | 'revoked'
  | 'unavailable';

export type SiteApplicationStatus = 'pending' | 'approved' | 'denied' | 'revoked';

export interface SiteAccessApplicantGuildSnapshot {
  id: string;
  name: string;
  iconHash: string | null;
  authority: 'owner' | 'administrator' | 'manage_guild' | 'member';
  permissions: string;
}

export interface SiteAccessApplicationSummary {
  id: string;
  userId: string;
  status: SiteApplicationStatus;
  revision: number;
  purpose: string;
  selectedGuildId: string | null;
  selectedGuildName: string | null;
  notes: string | null;
  publicReason: string | null;
  canReapply: boolean;
  cooldownUntil: string | null;
  submittedAt: string;
  decidedAt: string | null;
}

export type SiteApplicationHistoryEntry = Pick<SiteAccessApplicationSummary,
  'id' | 'status' | 'purpose' | 'publicReason' | 'submittedAt' | 'decidedAt'>;

export interface SiteAccessStatusSnapshot {
  status: SiteAccessState;
  allowed: boolean;
  isMaster: boolean;
  gateEnabled: boolean;
  canApply: boolean;
  application: SiteAccessApplicationSummary | null;
  publicReason: string | null;
  cooldownUntil: string | null;
  pendingCount?: number;
}

export const OWNER_LINK_PLATFORMS = ['GitHub', 'Discord', 'YouTube', 'Twitch', 'Kick', 'Instagram', 'TikTok', 'X', 'Bluesky', 'Facebook', 'Snapchat', 'Website'] as const;
export type OwnerLinkPlatform = typeof OWNER_LINK_PLATFORMS[number];
export type SiteOwnerLink = { platform: OwnerLinkPlatform; label: string; href: string };

export function safeOwnerHttps(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 300) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 300 ? url.href : null;
  } catch {
    return null;
  }
}

export function normalizeOwnerLinks(value: unknown): SiteOwnerLink[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).flatMap((item: Partial<SiteOwnerLink> | null) => {
    if (!item || !item.platform || !OWNER_LINK_PLATFORMS.includes(item.platform)) return [];
    const href = safeOwnerHttps(item.href);
    if (!href) return [];
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 48) : '';
    return [{ platform: item.platform, label: label || item.platform, href }];
  });
}

export function ownerDecorationUrl(asset?: string | null): string | undefined {
  return typeof asset === 'string' && /^a_[a-f0-9]{32}$/i.test(asset)
    ? 'https://cdn.discordapp.com/avatar-decoration-presets/' + asset + '.png?size=160'
    : undefined;
}

export interface SiteOwnerPublicProfile {
  enabled: boolean;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  avatarDecorationAsset?: string | null;
  socialLinks?: SiteOwnerLink[];
  accentColorHex: string | null;
  bio: string | null;
  profileUrl: string | null;
  roleLabel: string;
  source: 'cached_projection' | 'manual';
  updatedAt: string;
}

export interface SiteAccessEventRecord {
  id: string;
  applicationId: string | null;
  targetUserId: string;
  actorUserId: string;
  actorSource: 'web' | 'discord' | 'system';
  action: string;
  priorStatus: string | null;
  newStatus: string;
  internalNote: string | null;
  publicReason: string | null;
  createdAt: string;
}

export interface SiteAccessNotificationDeliveryRecord {
  id: string;
  applicationId: string;
  guildId: string;
  channelId: string;
  discordMessageId: string | null;
  discordMessageUrl: string | null;
  isSyntheticTest: boolean;
  status: 'queued' | 'sent' | 'ambiguous' | 'failed' | 'blocked_permissions' | 'deleted';
  syncedStatus: string | null;
  errorMessage: string | null;
  attemptCount: number;
  lastAttemptAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SiteAccessApplicationRecord {
  id: string;
  userId: string;
  status: SiteApplicationStatus;
  revision: number;
  username: string;
  globalName: string | null;
  avatarHash: string | null;
  purpose: string;
  selectedGuildId: string | null;
  selectedGuildName: string | null;
  notes: string | null;
  guildSnapshot: SiteAccessApplicantGuildSnapshot[];
  guildSnapshotPartial: boolean;
  guildSnapshotAt: string | null;
  snapshotRedactedAt: string | null;
  internalNote: string | null;
  publicReason: string | null;
  canReapply: boolean;
  cooldownUntil: string | null;
  decidedByUserId: string | null;
  decidedSource: 'web' | 'discord' | 'system' | null;
  decidedAt: string | null;
  submittedAt: string;
  createdAt: string;
  updatedAt: string;
  delivery: SiteAccessNotificationDeliveryRecord | null;
  events: SiteAccessEventRecord[];
}

export interface SiteAccessGrantRecord {
  userId: string;
  status: 'approved' | 'revoked';
  source: 'application' | 'manual_id';
  applicationId: string | null;
  username: string | null;
  globalName: string | null;
  avatarHash: string | null;
  internalNote: string | null;
  publicReason: string | null;
  grantedByUserId: string;
  grantedAt: string;
  revokedByUserId: string | null;
  revokedAt: string | null;
  updatedAt: string;
}

export interface SiteReviewCardTemplate {
  title: string;
  helperCopy: string;
  accentColorHex: string;
  showAvatar: boolean;
  showGuildSummary: boolean;
  showSelectedGuild: boolean;
  sectionOrder: Array<'identity' | 'answers' | 'guilds' | 'status'>;
}

export interface SiteNotificationConfig {
  guildId: string | null;
  guildName: string | null;
  channelId: string | null;
  channelName: string | null;
  privacyVerified: boolean;
  privacyAcknowledged: boolean;
  privacyNote: string | null;
  template: SiteReviewCardTemplate;
  updatedAt: string | null;
}

export interface SiteAdminServerRow {
  id: string;
  name: string;
  iconHash: string | null;
  owner: boolean;
  botPermissions: string;
  hasAdministrator: boolean;
  accessibleMembership: 'verified' | 'partial' | 'unknown';
  diagnosticStatus: 'healthy' | 'missing_permissions' | 'unavailable' | 'unknown';
  announcementIntakeEnabled: boolean | null;
  receiverConfigured: boolean | null;
  issuesSummary: string[];
  lastCheckedAt: string | null;
  freshness: 'live' | 'cached' | 'unknown';
}

export interface SiteAdminCutoverReadiness {
  gateEnabled: boolean;
  masterConfigured: boolean;
  migrationReady: boolean;
  notificationConfigured: boolean;
  notificationPrivacyReady: boolean;
  captchaConfigured: boolean;
  turnstileSiteKeyConfigured: boolean;
  approvedUserCount: number;
  pendingCount: number;
  staticPrimaryOrigin: string | null;
  staticFallbackOrigin: string | null;
  liveReleaseTag: string | null;
  cutoverEnabledAt: string | null;
}

export const SITE_REVIEW_CUSTOM_ID_PREFIX = 'isa:';
export const SITE_REVIEW_MODAL_PREFIX = 'isa_modal:';

export function buildReviewCustomId(
  action: 'approve' | 'deny' | 'deny_note' | 'revoke' | 'revoke_confirm',
  applicationId: string,
  revision: number,
): string {
  return `${SITE_REVIEW_CUSTOM_ID_PREFIX}${action}:${applicationId}:${revision}`;
}

export function parseReviewCustomId(customId: string): {
  action: 'approve' | 'deny' | 'deny_note' | 'revoke' | 'revoke_confirm';
  applicationId: string;
  revision: number;
} | null {
  if (!customId.startsWith(SITE_REVIEW_CUSTOM_ID_PREFIX)) return null;
  const parts = customId.slice(SITE_REVIEW_CUSTOM_ID_PREFIX.length).split(':');
  if (parts.length !== 3) return null;
  const [action, applicationId, revRaw] = parts;
  if (
    action !== 'approve' &&
    action !== 'deny' &&
    action !== 'deny_note' &&
    action !== 'revoke' &&
    action !== 'revoke_confirm'
  ) {
    return null;
  }
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(applicationId)) return null;
  if (!/^\d{1,6}$/.test(revRaw)) return null;
  const revision = Number.parseInt(revRaw, 10);
  if (!Number.isSafeInteger(revision) || revision < 1) return null;
  return { action, applicationId, revision };
}

export function buildDefaultReviewCardTemplate(): SiteReviewCardTemplate {
  return {
    title: 'Site access application',
    helperCopy: 'Review applicant details and grant or deny access to Intendant.',
    accentColorHex: '#52525b',
    showAvatar: true,
    showGuildSummary: true,
    showSelectedGuild: true,
    sectionOrder: ['identity', 'answers', 'guilds', 'status'],
  };
}

export function defaultOwnerPublicProfile(): SiteOwnerPublicProfile {
  return {
    enabled: true,
    displayName: 'Service administrator',
    username: 'intendant_owner',
    avatarUrl: null,
    bannerUrl: null,
    accentColorHex: '#27272a',
    bio: 'Reviews site access applications and operates this Intendant deployment.',
    profileUrl: null,
    roleLabel: 'Service administrator',
    source: 'manual',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}
