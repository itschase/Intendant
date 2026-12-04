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
    summary: string;
    permissions: PermissionDiagnosticItem[];
    channelScopeNote: string;
  };
  module: {
    id: 'diagnostics';
    name: 'Diagnostics';
    enabled: boolean;
    description: string;
  };
  attention: AttentionNotice[];
  auditEvents: AuditRecord[];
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
