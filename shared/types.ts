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
  | 'appearance';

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
  discordFieldNotice: string;
}

export interface SessionUser {
  id: string;
  username: string;
  globalName: string | null;
  avatarHash: string | null;
}

export interface SessionResponse {
  authenticated: boolean;
  configured: boolean;
  user: SessionUser | null;
  csrfToken: string | null;
}
