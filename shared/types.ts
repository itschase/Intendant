import type { SiteAccessStatusSnapshot } from './site-access';

export type InstallationStatus =
  | 'installed'
  | 'not_installed'
  | 'unavailable'
  | 'unknown';

export type DiagnosticOverallStatus =
  | 'healthy'
  | 'missing_permissions'
  | 'not_installed'
  | 'unavailable'
  | 'unknown';

export type PermissionCheckStatus =
  | 'granted'
  | 'missing'
  | 'unknown'
  | 'unavailable';

export type AuditOutcome =
  | 'ok'
  | 'denied'
  | 'missing_permissions'
  | 'not_installed'
  | 'disabled'
  | 'unavailable'
  | 'unknown';

export type UserAuthorityReason =
  | 'owner'
  | 'administrator'
  | 'manage_guild'
  | 'revoked_or_missing'
  | 'unavailable';

export type NavTab =
  | 'overview'
  | 'setup'
  | 'roles'
  | 'issues'
  | 'activity'
  | 'notifications'
  | 'members'
  | 'moderation'
  | 'appearance'
  | 'embeds'
  | 'announcements'
  | 'stats'
  | 'statistics-channels'
  | 'social'
  | 'creator-hub'
  | 'networks'
  | 'role-panels'
  | 'brand-kits'
  | 'content-bundles'
  | 'blueprints'
  | 'member-perks'
  | 'multi-server-publish'
  | 'creator-teams'
  | 'creator-sources'
  | 'campaign-briefs'
  | 'operator-review'
  | 'fan-subscriptions'
  | 'channel-directory'
  | 'launch-desk'
  | 'publishing-calendar'
  | 'server-operations';

export interface PermissionDiagnosticItem {
  key: string;
  label: string;
  requiredForPhase0: boolean;
  status: PermissionCheckStatus;
  explanation: string;
}

export interface AttentionNotice {
  id: string;
  severity: 'warning' | 'error' | 'unknown';
  title: string;
  affectedTarget: string | null;
  checkedAt: string | null;
  reason: string;
  nextStep: string;
}

export type IssueSeverity = 'error' | 'warning' | 'unknown';
export type IssueLifecycleStatus = 'open' | 'acknowledged' | 'resolved' | 'reopened';

export interface GuildIssue {
  id: string;
  guildId: string;
  issueKey: string;
  ruleKey: string;
  targetId: string;
  severity: IssueSeverity;
  status: IssueLifecycleStatus;
  title: string;
  affectedTarget: string | null;
  reason: string;
  expectedResult: string;
  observedResult: string;
  suggestedFix: string;
  evidence: Record<string, unknown> | null;
  stale: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
  lastVerifiedAt: string | null;
  acknowledgedAt: string | null;
  acknowledgedByUserId: string | null;
  resolvedAt: string | null;
  reopenedAt: string | null;
  lastAuditEventId: string | null;
}

export interface AuditRecord {
  id: string;
  guildId: string;
  interactionId: string | null;
  source: 'interaction' | 'dashboard';
  action: string;
  actorUserId: string;
  actorLabel: string;
  outcome: AuditOutcome;
  summary: string;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

export interface DiscordRolePermissionDelta {
  granted: string[];
  removed: string[];
  otherBitsChanged: boolean;
}

export interface DiscordNativeAuditEntry {
  id: string;
  source: 'discord_native';
  actionType: number;
  actionLabel: string;
  actorUserId: string | null;
  actorLabel: string;
  targetId: string | null;
  reason: string | null;
  createdAt: string;
  rolePermissionDelta?: DiscordRolePermissionDelta;
}

export interface DiscordNativeAuditResponse {
  guildId: string;
  status: 'available' | 'missing_permissions' | 'unavailable' | 'not_installed';
  retentionNote: string;
  message: string;
  entries: DiscordNativeAuditEntry[];
}

export interface GuildSummary {
  id: string;
  name: string;
  iconHash: string | null;
  bannerHash?: string | null;
  splashHash?: string | null;
  authorityReason: UserAuthorityReason;
  installationStatus: InstallationStatus;
  diagnosticStatus: DiagnosticOverallStatus;
  diagnosticsEnabled: boolean;
  lastDiagnosticAt: string | null;
  lastSuccessfulCheckAt: string | null;
}

export type InstallPermissionMode = 'admin';

export interface InstallUrlsResponse {
  configured: boolean;
  canGenerateInvite: boolean;
  guildId: string | null;
  integrationType: 0;
  scopes: string[];
  adminUrl: string | null;
  adminPermissionsBitfield: string;
  note: string;
}

export interface GuildInstallSupport {
  canGenerateInvite: boolean;
  inviteUrl: string | null;
  adminInviteUrl: string | null;
  integrationType: 0;
  scopes: string[];
  requestedPermissionsBitfield: string;
  requestedPermissionLabels: string[];
  note: string;
}

export interface GuildDetail {
  guild: GuildSummary;
  userAuthority: {
    authorized: boolean;
    reason: UserAuthorityReason;
    checkedAt: string;
  };
  botAccess: {
    installationStatus: InstallationStatus;
    hasAdministratorGrant: boolean | null;
    checkedAt: string;
    lastSuccessfulCheckAt: string | null;
    summary: string;
    permissions: PermissionDiagnosticItem[];
    roleHierarchy?: {
      highestBotRoleName: string;
      highestServerRoleName: string;
      rolesAboveBot: number;
    };
    channelScopeNote: string;
  };
  installSupport: GuildInstallSupport;
  module: {
    id: 'diagnostics';
    name: 'Diagnostics';
    enabled: boolean;
    description: string;
  };
  attention: AttentionNotice[];
  issues?: GuildIssue[];
  unreadNotificationCount?: number;
  auditEvents: AuditRecord[];
}

export type RolePermissionCategory =
  | 'elevated'
  | 'management'
  | 'moderation'
  | 'general';

export interface RoleMeaningfulPermission {
  key: string;
  label: string;
  category: RolePermissionCategory;
  description: string;
}

export type RoleHierarchyRelation =
  | 'everyone'
  | 'above_bot'
  | 'bot_highest'
  | 'below_bot'
  | 'unknown';

export type RoleManageabilityStatus =
  | 'manageable'
  | 'blocked_everyone'
  | 'blocked_managed'
  | 'blocked_hierarchy'
  | 'blocked_bot_highest'
  | 'blocked_missing_permission'
  | 'unknown';

export interface RoleChannelOverwriteSummary {
  channelId: string;
  channelName: string;
  channelType:
    | 'text'
    | 'voice'
    | 'category'
    | 'announcement'
    | 'stage'
    | 'forum'
    | 'other';
  allowedLabels: string[];
  deniedLabels: string[];
}

export interface GuildRoleItem {
  id: string;
  name: string;
  position: number;
  colorHex: string | null;
  roleColorStyle?: 'none' | 'solid' | 'gradient' | 'holographic';
  hoist: boolean;
  mentionable: boolean;
  isEveryone: boolean;
  managed: boolean;
  managedReason: string | null;
  botHoldsRole: boolean;
  isBotHighestRole: boolean;
  hierarchyRelation: RoleHierarchyRelation;
  hierarchyExplanation: string;
  manageability: RoleManageabilityStatus;
  manageabilityExplanation: string;
  rawPermissions: string;
  meaningfulPermissions: RoleMeaningfulPermission[];
  hasAdministrator: boolean;
  channelOverwrites: RoleChannelOverwriteSummary[];
}

export type ChannelCoverageStatus =
  | 'partial_verified'
  | 'unknown'
  | 'unavailable';

export interface PermissionReviewChannel {
  id: string;
  name: string;
  type: 'text' | 'announcement';
  canSend: boolean;
  canEmbed: boolean;
  canAttach: boolean;
  canManageWebhooks: boolean;
}

export interface GuildRolesResponse {
  guild: {
    id: string;
    name: string;
    iconHash: string | null;
  };
  checkedAt: string;
  lastSuccessfulCheckAt: string | null;
  userAuthority: {
    authorized: boolean;
    reason: UserAuthorityReason;
    checkedAt: string;
  };
  installationStatus: InstallationStatus;
  rateLimited: boolean;
  retryAfterSeconds: number | null;
  statusMessage: string;
  botRoleContext: {
    botHasAdministrator: boolean | null;
    botHasManageRoles: boolean | null;
    botHasViewChannel: boolean | null;
    botHighestRoleId: string | null;
    botHighestRoleName: string | null;
    botHighestRolePosition: number | null;
    botRoleIds: string[];
  };
  /** Message channels visible to the current viewer in this Discord observation. */
  deliveryChannels?: PermissionReviewChannel[];
  channelCoverage: {
    status: ChannelCoverageStatus;
    checkedVisibleChannels: number;
    summary: string;
    unverifiedScopes: string[];
  };
  roles: GuildRoleItem[];
}

export type NotificationCadence = 'realtime' | 'daily' | 'weekly' | 'disabled';

export interface NotificationPreferences {
  guildId: string;
  enabledSeverities: IssueSeverity[];
  mutedRules: string[];
  cadence: NotificationCadence;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  timezone: string;
  staffChannelId: string | null;
  staffChannelName: string | null;
  staffChannelEnabled: boolean;
  urgentAlertsEnabled: boolean;
  allowRoleMentions: string[];
  dmOptIn: boolean;
  updatedAt: string;
}

export interface ManagerNotificationItem {
  id: string;
  guildId: string;
  issueId: string | null;
  auditEventId: string | null;
  category: 'urgent_change' | 'issue_finding' | 'digest' | 'system';
  severity: IssueSeverity;
  title: string;
  summary: string;
  readAt: string | null;
  createdAt: string;
}

export type DeliveryStatus =
  | 'pending'
  | 'sent'
  | 'failed'
  | 'ambiguous'
  | 'blocked_disabled'
  | 'blocked_permissions'
  | 'rate_limited';

export interface NotificationDeliveryRecord {
  id: string;
  guildId: string;
  destinationType: 'staff_channel' | 'discord_dm';
  destinationId: string;
  destinationLabel: string;
  category: 'test' | 'digest' | 'urgent_alert';
  payloadSummary: string;
  allowedRoleIds: string[];
  status: DeliveryStatus;
  providerMessageId: string | null;
  errorMessage: string | null;
  attemptCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface StaffChannelOption {
  id: string;
  name: string;
  categoryName?: string | null;
  botCanSend: boolean;
}

export interface NotificationsWorkspaceResponse {
  guild: GuildSummary;
  inbox: ManagerNotificationItem[];
  unreadCount: number;
  preferences: NotificationPreferences;
  deliveries: NotificationDeliveryRecord[];
  availableChannels: StaffChannelOption[];
  channelsStatus: 'available' | 'unavailable' | 'not_installed';
  channelsNote: string;
  digestPreview: {
    headline: string;
    bodyLines: string[];
    linkUrl: string;
  };
  dmSupportNote: string;
}

export interface GuildMemberRoleBadge {
  id: string;
  name: string;
  colorHex: string | null;
  position: number;
}

export interface GuildMemberSummary {
  userId: string;
  username: string;
  globalName: string | null;
  nick: string | null;
  displayName: string;
  isBot: boolean;
  joinedAt: string | null;
  pending: boolean;
  communicationDisabledUntil: string | null;
  userAvatarHash: string | null;
  guildAvatarHash: string | null;
  userBannerHash: string | null;
  avatarDecorationData: { asset: string; skuId?: string } | null;
  roleIds: string[];
  roles: GuildMemberRoleBadge[];
  highestRoleName: string | null;
}

export interface GuildMembersResponse {
  guild: {
    id: string;
    name: string;
    iconHash: string | null;
  };
  status: 'available' | 'missing_intent_or_permissions' | 'not_installed' | 'unavailable';
  coverageNote: string;
  intentRequirementNote: string;
  checkedAt: string;
  members: GuildMemberSummary[];
  hasMore: boolean;
  nextAfter: string | null;
  visibleChannels: Array<{ id: string; name: string; type: number }>;
  roles: GuildMemberRoleBadge[];
}

export interface MemberChannelAccessFactor {
  sourceType:
    | 'owner'
    | 'administrator'
    | 'everyone_base'
    | 'role_base'
    | 'everyone_overwrite'
    | 'role_overwrite'
    | 'member_overwrite'
    | 'timeout';
  label: string;
  effect: string;
}

export interface MemberChannelAccessResponse {
  guildId: string;
  memberId: string;
  memberDisplayName: string;
  channelId: string;
  channelName: string;
  effectiveViewChannel: boolean | 'unknown';
  effectiveSendMessages: boolean | 'unknown';
  isServerOwner: boolean;
  hasAdministratorBypass: boolean;
  isTimedOut: boolean;
  contributingFactors: MemberChannelAccessFactor[];
  missingInputs: string[];
  recommendedReview: string;
}

export type AppearancePresetId =
  | 'neutral_graphite'
  | 'charcoal_contrast'
  | 'obsidian_border'
  | 'warm_ash';

export type AppearanceSurfaceStyle = 'solid' | 'subtle_grid' | 'framed';
export type AppearanceBackgroundPattern = 'none' | 'dot_matrix' | 'hairline_grid';
export type AppearanceAvatarFrame = 'rounded' | 'square_bordered' | 'ring_subtle';
export type AppearanceProfileEffect = 'none' | 'subtle_sheen' | 'status_pulse';

export interface GuildAppearanceSettings {
  guildId: string;
  version: number;
  presetId: AppearancePresetId;
  surfaceStyle: AppearanceSurfaceStyle;
  backgroundPattern: AppearanceBackgroundPattern;
  customBackgroundUrl: string | null;
  avatarFrame: AppearanceAvatarFrame;
  profileEffect: AppearanceProfileEffect;
  reducedMotionFallback: boolean;
  updatedByUserId: string | null;
  updatedAt: string;
}

export interface BotProfileFieldOutcome {
  status: 'updated' | 'unchanged' | 'unsupported_or_restricted' | 'failed';
  message: string;
}

export interface GuildAppearanceResponse {
  guild: GuildSummary;
  settings: GuildAppearanceSettings;
  discordAssets: {
    iconUrl: string | null;
    bannerUrl: string | null;
    splashUrl: string | null;
    iconAnimated: boolean;
    bannerAnimated: boolean;
  };
  botNickname: {
    current: string | null;
    editable: boolean;
    reason: string;
  };
  botProfile: {
    nick: string | null;
    bio: string | null;
    avatarUrl: string | null;
    bannerUrl: string | null;
    editable: boolean;
    reason: string;
    endpointNote: string;
    verifiedAt: string | null;
    lastFieldOutcomes: Record<string, BotProfileFieldOutcome> | null;
  };
  senderProfiles: SenderProfileRecord[];
  mediaAssets: GuildMediaAsset[];
  webhookOptions?: Array<Pick<GuildWebhookRecord, 'id' | 'name'>>;
  discordFieldNotice: string;
}

export interface SessionUser {
  id: string;
  username: string;
  globalName: string | null;
  avatarHash: string | null;
  bannerHash?: string | null;
  accentColor?: number | null;
  avatarDecorationAsset?: string | null;
}

export interface SessionResponse {
  authenticated: boolean;
  configured: boolean;
  user: SessionUser | null;
  csrfToken: string | null;
  access?: SiteAccessStatusSnapshot;
  turnstileSiteKey?: string | null;
}

// --- Embed Studio & Channel Publishing ---

export type EmbedMessageMode = 'classic' | 'components_v2';
export type EmbedTemplateCategory = 'announcement' | 'creator_activity' | 'custom';
export type MissingVariableBehavior = 'hide_field' | 'fallback';

export interface EmbedFieldSpec {
  id: string;
  name: string;
  value: string;
  inline: boolean;
  missingBehavior?: MissingVariableBehavior;
  fallback?: string;
}

export interface ClassicEmbedSpec {
  id: string;
  authorName?: string;
  authorUrl?: string;
  authorIconUrl?: string;
  title?: string;
  url?: string;
  description?: string;
  colorHex?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  fields: EmbedFieldSpec[];
  footerText?: string;
  footerIconUrl?: string;
  timestampMode?: 'none' | 'now' | 'event' | 'custom';
  customTimestamp?: string;
}

export interface EmbedLinkButtonSpec {
  id: string;
  label: string;
  url: string;
  action?: 'creator_directory';
}

export interface EmbedAttachmentSpec {
  mediaAssetId: string;
  filename: string;
  description?: string;
}

export type ComponentsV2Block =
  | { id: string; type: 'text_display'; content: string }
  | { id: string; type: 'separator'; divider: boolean; spacing: 1 | 2 }
  | {
      id: string;
      type: 'media_gallery';
      items: Array<{ id: string; url: string; description?: string; spoiler?: boolean }>;
    }
  | {
      id: string;
      type: 'section';
      texts: string[];
      accessory?:
        | { type: 'thumbnail'; url: string; description?: string }
        | { type: 'link_button'; label: string; url: string };
    }
  | { id: string; type: 'action_row'; buttons: EmbedLinkButtonSpec[] }
  | {
      id: string;
      type: 'container';
      accentColorHex?: string;
      spoiler?: boolean;
      blocks: ComponentsV2Block[];
    };

export interface EmbedMessageDraft {
  content: string;
  embeds: ClassicEmbedSpec[];
  linkButtons: EmbedLinkButtonSpec[];
  attachments: EmbedAttachmentSpec[];
  componentsV2: ComponentsV2Block[];
  suppressEmbeds?: boolean;
}

export type TemplateSampleVariables = Record<string, string>;

export interface EmbedTemplateRevision {
  id: string;
  guildId: string;
  templateId: string;
  version: number;
  messageMode: EmbedMessageMode;
  payload: EmbedMessageDraft;
  sampleVars: TemplateSampleVariables;
  changeNote: string | null;
  createdByUserId: string;
  createdAt: string;
}

export interface EmbedTemplateRecord {
  id: string;
  guildId: string;
  name: string;
  description: string | null;
  category: EmbedTemplateCategory;
  messageMode: EmbedMessageMode;
  draftPayload: EmbedMessageDraft;
  draftSampleVars: TemplateSampleVariables;
  publishedRevisionId: string | null;
  publishedVersion: number;
  archivedAt: string | null;
  createdByUserId: string;
  updatedByUserId: string;
  createdAt: string;
  updatedAt: string;
  revisions: EmbedTemplateRevision[];
}

export type GuildMediaAssetKind =
  | 'logo'
  | 'avatar'
  | 'banner'
  | 'thumbnail'
  | 'attachment'
  | 'branded_card';

export interface GuildMediaAsset {
  id: string;
  guildId: string;
  name: string;
  kind: GuildMediaAssetKind;
  sourceType: 'external_url' | 'uploaded' | 'generated_card';
  previewUrl: string;
  discordFetchUrl: string;
  contentType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  cardConfig: Record<string, unknown> | null;
  createdAt: string;
}

export interface GuildWebhookRecord {
  id: string;
  guildId: string;
  channelId: string;
  channelName: string;
  discordWebhookId: string;
  name: string;
  avatarUrl: string | null;
  managedByIntendant: boolean;
  status: 'active' | 'disabled' | 'revoked' | 'invalid';
  verifiedAt: string | null;
  rotatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SenderProfileRecord {
  id: string;
  guildId: string;
  name: string;
  avatarUrl: string | null;
  defaultWebhookId: string | null;
  updatedAt: string;
}

export type PublishSenderMode = 'bot' | 'managed_webhook' | 'existing_webhook';

export type EmbedPublicationStatus =
  | 'pending'
  | 'sent'
  | 'edited'
  | 'deleted'
  | 'failed'
  | 'ambiguous'
  | 'rate_limited'
  | 'blocked_permissions';

export interface EmbedPublicationRecord {
  id: string;
  guildId: string;
  templateId: string;
  revisionId: string;
  revisionVersion: number;
  messageMode: EmbedMessageMode;
  isTest: boolean;
  channelId: string;
  channelName: string;
  threadId: string | null;
  threadName: string | null;
  senderMode: PublishSenderMode;
  webhookId: string | null;
  senderProfileId: string | null;
  senderNameSnapshot: string;
  senderAvatarUrl: string | null;
  allowedRoleIds: string[];
  status: EmbedPublicationStatus;
  discordMessageId: string | null;
  discordMessageUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  actionableHint: string | null;
  renderedSummary: string;
  actorUserId: string;
  actorLabel: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduledPublicationRecord {
  id: string;
  guildId: string;
  templateId: string;
  revisionId: string;
  channelId: string;
  channelName: string;
  threadId: string | null;
  senderMode: PublishSenderMode;
  webhookId: string | null;
  senderProfileId: string | null;
  allowedRoleIds: string[];
  timezone: string;
  nextRunAt: string;
  recurrence: 'once' | 'daily' | 'weekly';
  status: 'scheduled' | 'paused' | 'completed' | 'failed' | 'cancelled';
  lastRunAt: string | null;
  lastPublicationId: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DestinationChannelOption {
  id: string;
  name: string;
  type: number;
  parentId?: string | null;
  categoryName?: string | null;
  isThread: boolean;
  botCanSend: boolean;
  botCanEmbed: boolean;
  botCanAttach: boolean;
  botCanManageWebhooks: boolean;
}

export interface EmbedsWorkspaceResponse {
  guild: GuildSummary;
  templates: EmbedTemplateRecord[];
  mediaAssets: GuildMediaAsset[];
  webhooks: GuildWebhookRecord[];
  senderProfiles: SenderProfileRecord[];
  publications: EmbedPublicationRecord[];
  scheduledJobs: ScheduledPublicationRecord[];
  scheduleDelivery?: 'active' | 'inactive';
  availableChannels: DestinationChannelOption[];
  channelsStatus: 'available' | 'unavailable' | 'not_installed';
  channelsNote: string;
  roles: GuildMemberRoleBadge[];
}

// --- Social Alerts ---

export type SocialProviderId = 'twitch' | 'youtube' | 'rss' | 'kick' | 'github' | 'bluesky';

export type SocialSubscriptionStatus =
  | 'active'
  | 'pending'
  | 'setup_required'
  | 'degraded'
  | 'revoked'
  | 'disconnected'
  | 'rate_limited';

export interface SocialProviderCapability {
  provider: SocialProviderId;
  label: string;
  transport: 'eventsub_webhook' | 'pubsub_atom' | 'rss_poll' | 'oauth_eventsub' | 'rest_poll';
  ready: boolean;
  setupNote: string;
  eventTypes: Array<{ id: string; label: string }>;
  accountRequirement: string;
  freshnessNote: string;
  sampleHandlePlaceholder: string;
}

export interface SocialSourceRecord {
  id: string;
  provider: SocialProviderId;
  externalId: string;
  handle: string;
  displayName: string;
  canonicalUrl: string;
  avatarUrl?: string;
  subscriptionStatus: SocialSubscriptionStatus;
  leaseExpiresAt: string | null;
  lastEventAt: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

export type YouTubeSenderName = 'provider' | 'channel' | 'webhook';

export interface SocialAlertMessage {
  introText?: string;
  layout: 'card' | 'compact';
  title: string;
  body: string;
  linkLabel: string;
  accentColor: string;
  showThumbnail?: boolean;
}

export interface SocialAlertRuleRecord {
  networkDestination?: boolean;
  message?: SocialAlertMessage | null;
  id: string;
  guildId: string;
  sourceId: string;
  provider: SocialProviderId;
  name: string;
  enabled: boolean;
  eventTypes: string[];
  channelId: string;
  channelName: string;
  threadId: string | null;
  templateId: string;
  revisionId: string;
  pinnedVersion: number;
  latestPublishedVersion: number;
  senderMode: PublishSenderMode;
  webhookId: string | null;
  senderProfileId: string | null;
  senderNameOverride: string | null;
  senderAvatarOverride: string | null;
  allowRoleMentions: string[];
  authorFilter: string | null;
  keywordFilters: string[];
  cooldownSeconds: number;
  offlineEditEnabled: boolean;
  lastReceivedAt: string | null;
  lastDeliveredAt: string | null;
  lastError: string | null;
  source: SocialSourceRecord;
  youtubeSenderName?: YouTubeSenderName;
  updatedAt: string;
}

export interface SocialAlertDeliveryRecord {
  id: string;
  guildId: string;
  ruleId: string;
  ruleName: string;
  provider: SocialProviderId;
  providerEventId: string;
  eventTitle: string;
  isTest?: boolean;
  messageRemoved?: boolean;
  canEdit?: boolean;
  publicationId: string | null;
  status:
    | 'pending'
    | 'sent'
    | 'edited'
    | 'skipped_cooldown'
    | 'skipped_filter'
    | 'paused'
    | 'failed'
    | 'ambiguous'
    | 'blocked_permissions'
    | 'rate_limited';
  discordMessageId: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SocialDeliveryMessageDetails {
  deliveryId: string;
  message: SocialAlertMessage;
  provider: SocialProviderId;
  eventTitle: string;
  channelName: string;
  discordMessageUrl?: string;
  previewVariables?: TemplateSampleVariables;
  updatedAt?: string;
  senderName?: string;
  senderAvatarUrl?: string | null;
}

export interface SocialDeliveryRefreshResult {
  updatedAt: string;
}

export interface SocialDeliveryPage {
  deliveries: SocialAlertDeliveryRecord[];
  page: number;
  total: number;
  pageSize: number;
}

export interface SocialDeliveryRemoveResult {
  removedIds: string[];
  failed: Array<{ id: string; message: string }>;
}

export interface YouTubeUploadOption {
  id: string;
  title: string;
  authorName: string;
  url: string;
  thumbnailUrl: string;
  publishedAt: string;
  alreadyPosted?: boolean;
}

export interface YouTubeUploadList {
  videos: YouTubeUploadOption[];
  channelId: string;
  channelName: string;
  roleCount: number;
}

export interface YouTubeUploadSendResult {
  ok: boolean;
  alreadyPosted?: boolean;
  cleanupNotice?: string;
  rules: SocialAlertRuleRecord[];
  deliveries: SocialAlertDeliveryRecord[];
}

export interface YouTubeUploadSendInput {
  videoId: string;
  mode: 'test' | 'post';
  expectedChannelId: string;
  pingRoles?: boolean;
  resendId?: string;
  replacePrevious?: boolean;
}

export interface SocialWorkspaceResponse {
  guild: GuildSummary;
  capabilities: SocialProviderCapability[];
  rules: SocialAlertRuleRecord[];
  deliveries: SocialAlertDeliveryRecord[];
  templates: EmbedTemplateRecord[];
  webhooks: GuildWebhookRecord[];
  senderProfiles: SenderProfileRecord[];
  availableChannels: DestinationChannelOption[];
  channelsStatus: 'available' | 'unavailable' | 'not_installed';
  channelsNote: string;
  roles: GuildMemberRoleBadge[];
}


export type StudioPublishInput = (
  | { templateId: string; revisionId?: string | null; draft?: never; messageMode?: never }
  | { draft: EmbedMessageDraft; messageMode: EmbedMessageMode; templateId?: never; revisionId?: never }
) & {
  channelId: string;
  threadId?: string | null;
  senderMode: PublishSenderMode;
  webhookId?: string | null;
  senderProfileId?: string | null;
  senderNameOverride?: string | null;
  senderAvatarOverride?: string | null;
  allowedRoleIds?: string[];
  variables?: TemplateSampleVariables;
  isTest?: boolean;
  idempotencyKey?: string | null;
  reconcileAction?: 'retry_after_reconcile' | null;
};
