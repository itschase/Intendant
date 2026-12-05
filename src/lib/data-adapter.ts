import type {
  AuditRecord,
  DiscordNativeAuditResponse,
  GuildAppearanceResponse,
  GuildAppearanceSettings,
  GuildDetail,
  GuildIssue,
  GuildMembersResponse,
  GuildRolesResponse,
  GuildSummary,
  InstallUrlsResponse,
  MemberChannelAccessResponse,
  NotificationDeliveryRecord,
  NotificationPreferences,
  NotificationsWorkspaceResponse,
  SessionResponse,
} from '../../shared/types';

export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'BOT_ADMINISTRATOR_REQUIRED'
  | 'DISCORD_SESSION_REVOKED'
  | 'GUILD_ACCESS_DENIED'
  | 'DISCORD_API_UNAVAILABLE'
  | 'DISCORD_AUTHORITY_UNAVAILABLE'
  | 'OAUTH_NOT_CONFIGURED'
  | 'UNSAFE_MENTIONS_BLOCKED'
  | 'DELIVERY_DISABLED'
  | 'DELIVERY_RECONCILIATION_REQUIRED'
  | 'QUIET_HOURS_ACTIVE'
  | 'CHANNEL_ACCESS_DENIED'
  | 'INVALID_ASSET_URL'
  | 'ISSUE_NOT_FOUND'
  | 'UNKNOWN';

export class AdapterError extends Error {
  status: number;
  code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface IntendantAdapter {
  readonly mode: 'live' | 'fixture';
  readonly signInUrl: string | null;
  buildSignInUrl(returnTo?: string): string | null;
  getSession(): Promise<SessionResponse>;
  getInstallUrls(guildId?: string): Promise<InstallUrlsResponse>;
  listGuilds(serverId?: string): Promise<GuildSummary[]>;
  getGuildDetail(guildId: string): Promise<GuildDetail>;
  getGuildRoles(guildId: string): Promise<GuildRolesResponse>;
  refreshDiagnostics(guildId: string): Promise<GuildDetail>;
  setDiagnosticsEnabled(guildId: string, enabled: boolean): Promise<GuildDetail>;
  acknowledgeIssue(
    guildId: string,
    issueId: string,
  ): Promise<{ issue: GuildIssue; issues: GuildIssue[]; auditEvents: AuditRecord[] }>;
  reopenIssue(
    guildId: string,
    issueId: string,
  ): Promise<{ issue: GuildIssue; issues: GuildIssue[]; auditEvents: AuditRecord[] }>;
  getDiscordAuditLog(guildId: string): Promise<DiscordNativeAuditResponse>;
  getNotificationsWorkspace(guildId: string): Promise<NotificationsWorkspaceResponse>;
  updateNotificationPreferences(
    guildId: string,
    patch: Partial<NotificationPreferences>,
  ): Promise<{ preferences: NotificationPreferences }>;
  markNotificationRead(
    guildId: string,
    notificationId: string,
  ): Promise<{ ok: boolean; unreadCount: number }>;
  sendStaffNotification(
    guildId: string,
    category: 'test' | 'digest',
    payload?: {
      channelId?: string;
      transitionDedupeKey?: string;
      reconcileAction?: 'mark_confirmed' | 'retry_after_reconcile';
      reconcileDeliveryId?: string;
    },
  ): Promise<{
    ok: boolean;
    status?: string;
    messageId?: string;
    error?: string;
    deliveries: NotificationDeliveryRecord[];
  }>;
  getGuildMembers(
    guildId: string,
    options?: { limit?: number; after?: string | null },
  ): Promise<GuildMembersResponse>;
  getMemberChannelAccess(
    guildId: string,
    memberId: string,
    channelId: string,
  ): Promise<MemberChannelAccessResponse>;
  getGuildAppearance(guildId: string): Promise<GuildAppearanceResponse>;
  updateGuildAppearance(
    guildId: string,
    patch: Partial<GuildAppearanceSettings> & { botNickname?: string | null },
  ): Promise<GuildAppearanceResponse>;
  resetGuildAppearance(guildId: string): Promise<GuildAppearanceResponse>;
  signOut(): Promise<void>;
}
