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

export interface GuildSummary {
  id: string;
  name: string;
  iconHash: string | null;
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
