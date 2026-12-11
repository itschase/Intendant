import type { StudioPublishInput } from '../../shared/types';
import type { SocialAlertMessage, SocialDeliveryMessageDetails, SocialDeliveryPage, SocialDeliveryRefreshResult, SocialDeliveryRemoveResult, YouTubeUploadList, YouTubeUploadSendInput, YouTubeUploadSendResult } from '../../shared/types';
import type {
  SiteAccessApplicationRecord,
  SiteAccessGrantRecord,
  SiteAccessNotificationDeliveryRecord,
  SiteAccessStatusSnapshot,
  SiteApplicationHistoryEntry,
  SiteAdminCutoverReadiness,
  SiteAdminServerRow,
  SiteNotificationConfig,
  SiteOwnerPublicProfile,
  SiteReviewCardTemplate,
} from '../../shared/site-access';
import type {
  SiteDocument,
  SiteMediaAsset,
  SitePageRecord,
  SitePageRevisionRecord,
  SitePublicProjection,
  SiteRedirectRecord,
  SiteReleaseRecord,
} from '../../shared/site-pages';
import type { CommunityStatsClient } from './community-stats-client';
import type { ModerationClient } from './moderation-client';
import type {
  AuditRecord,
  DiscordNativeAuditResponse,
  EmbedMessageDraft,
  EmbedMessageMode,
  EmbedPublicationRecord,
  EmbedsWorkspaceResponse,
  EmbedTemplateCategory,
  EmbedTemplateRecord,
  EmbedTemplateRevision,
  GuildAppearanceResponse,
  GuildAppearanceSettings,
  GuildDetail,
  GuildIssue,
  GuildMediaAsset,
  GuildMediaAssetKind,
  GuildMembersResponse,
  GuildRolesResponse,
  GuildSummary,
  GuildWebhookRecord,
  InstallUrlsResponse,
  MemberChannelAccessResponse,
  NotificationDeliveryRecord,
  NotificationPreferences,
  NotificationsWorkspaceResponse,
  PublishSenderMode,
  ScheduledPublicationRecord,
  SenderProfileRecord,
  SessionResponse,
  SocialAlertDeliveryRecord,
  SocialAlertRuleRecord,
  SocialProviderId,
  SocialWorkspaceResponse,
  TemplateSampleVariables,
} from '../../shared/types';

export type ApiErrorCode =
  | 'INVALID_PURPOSE'
  | 'INVALID_GUILD_ID'
  | 'MASTER_BYPASS'
  | 'UNAUTHENTICATED'
  | 'BOT_ADMINISTRATOR_REQUIRED'
  | 'BOT_PERMISSIONS_UNVERIFIED'
  | 'DISCORD_SESSION_REVOKED'
  | 'GUILD_ACCESS_DENIED'
  | 'DISCORD_API_UNAVAILABLE'
  | 'DISCORD_AUTHORITY_UNAVAILABLE'
  | 'DISCORD_SERVER_LOOKUP_UNAVAILABLE'
  | 'OAUTH_NOT_CONFIGURED'
  | 'UNSAFE_MENTIONS_BLOCKED'
  | 'DELIVERY_DISABLED'
  | 'DELIVERY_RECONCILIATION_REQUIRED'
  | 'QUIET_HOURS_ACTIVE'
  | 'CHANNEL_ACCESS_DENIED'
  | 'INVALID_ASSET_URL'
  | 'ISSUE_NOT_FOUND'
  | 'EMBED_VALIDATION_FAILED'
  | 'COMPONENTS_V2_MODE_IMMUTABLE'
  | 'WEBHOOK_GUILD_MISMATCH'
  | 'WEBHOOK_VERIFICATION_FAILED'
  | 'INVALID_SENDER_PROFILE'
  | 'INVALID_DEFAULT_WEBHOOK'
  | 'SENDER_PROFILE_NOT_SAVED'
  | 'INVALID_SOCIAL_SOURCE'
  | 'SITE_ACCESS_REQUIRED'
  | 'SITE_ACCESS_UNAVAILABLE'
  | 'MASTER_ADMIN_REQUIRED'
  | 'REVISION_CONFLICT'
  | 'TURNSTILE_FAILED'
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
  getStatsClient?(): CommunityStatsClient;
  getModerationClient?(): ModerationClient;
  buildSignInUrl(returnTo?: string): string | null;
  getSession(options?: { includePendingCount?: boolean }): Promise<SessionResponse>;
  getPublicSite(): Promise<SitePublicProjection>;
  getAccessStatus(options?: { includeGuilds?: boolean; includeHistory?: boolean }): Promise<{
    history?: SiteApplicationHistoryEntry[];
    access: SiteAccessStatusSnapshot;
    guildOptions?: Array<{ id: string; name: string; authority: string }>;
  }>;
  submitAccessApplication(input: {
    purpose: string;
    selectedGuildId?: string | null;
    notes?: string | null;
    turnstileToken?: string;
    ownerTest?: boolean;
  }): Promise<{ ok: boolean; deduplicated?: boolean; access: SiteAccessStatusSnapshot }>;

  // Owner-only Site Administration
  getAdminOverview(): Promise<{
    readiness: SiteAdminCutoverReadiness;
    ownerProfile: SiteOwnerPublicProfile;
    reapplyCooldownHours: number;
  }>;
  updateAdminCutover(gateEnabled: boolean): Promise<{ readiness: SiteAdminCutoverReadiness }>;
  updateAdminOwnerProfile(
    patch: Partial<SiteOwnerPublicProfile> & { syncFromSession?: boolean },
  ): Promise<{ ownerProfile: SiteOwnerPublicProfile }>;
  listAdminServers(options?: { q?: string; page?: number }): Promise<{
    servers: SiteAdminServerRow[];
    total: number;
    page: number;
    pageSize: number;
    complete: boolean;
    rateLimited: boolean;
    error: string | null;
  }>;
  inspectAdminServer(guildId: string): Promise<{
    server: SiteAdminServerRow;
    summary: string;
    roleHierarchy: { highestBotRoleName: string | null; highestServerRoleName: string | null; rolesAboveBot: number } | null;
    permissions: unknown;
  }>;
  listAdminApplications(options?: { status?: string; q?: string; page?: number }): Promise<{
    applications: SiteAccessApplicationRecord[];
    counts: Record<string, number>;
    total: number;
    page: number;
    pageSize: number;
  }>;
  decideAdminApplication(
    applicationId: string,
    input: {
      decision: 'approve' | 'deny' | 'revoke' | 'reopen';
      expectedRevision?: number;
      internalNote?: string | null;
      publicReason?: string | null;
      allowReapply?: boolean;
      cooldownHours?: number;
    },
  ): Promise<{ ok: boolean; application: SiteAccessApplicationRecord; discordSyncError: string | null }>;
  retryAdminApplicationNotify(
    applicationId: string,
    reconcileConfirm?: boolean,
  ): Promise<{
    ok: boolean;
    deliveryStatus: string;
    error: string | null;
    application: SiteAccessApplicationRecord | null;
  }>;
  deleteAdminApplication(applicationId: string, expectedRevision: number): Promise<{ ok: boolean }>;
  redactAdminApplicationSnapshot(
    applicationId: string,
  ): Promise<{ ok: boolean; application: SiteAccessApplicationRecord | null }>;
  listAdminUsers(options?: { status?: string; q?: string }): Promise<{ users: SiteAccessGrantRecord[] }>;
  allowlistAdminUser(input: {
    userId: string;
    internalNote?: string | null;
  }): Promise<{ ok: boolean; discordReadbackVerified: boolean; user: SiteAccessGrantRecord }>;
  revokeAdminUser(
    userId: string,
    input?: { internalNote?: string | null; publicReason?: string | null },
  ): Promise<{ ok: boolean; user: SiteAccessGrantRecord; discordSyncError: string | null }>;
  getAdminNotificationChannels(guildId: string): Promise<{
    channels: Array<{
      id: string;
      name: string;
      type: number;
      parentId: string | null;
      privacyStatus: 'private' | 'public_warning';
    }>;
  }>;
  getAdminNotifications(): Promise<{
    config: SiteNotificationConfig;
    recentDeliveries: SiteAccessNotificationDeliveryRecord[];
  }>;
  updateAdminNotifications(input: {
    guildId: string;
    guildName?: string | null;
    channelId: string;
    channelName?: string | null;
    privacyAcknowledged?: boolean;
    template?: SiteReviewCardTemplate;
  }): Promise<{ ok: boolean; config: SiteNotificationConfig }>;
  sendAdminTestNotification(): Promise<{
    ok: boolean;
    messageId: string | null;
    messageUrl: string | null;
  }>;

  // Owner-only Visual Pages Editor & Publisher
  getAdminPagesWorkspace(): Promise<{
    site: SiteDocument;
    siteDraftRevision: number;
    liveReleaseId: string | null;
    directPublishingAvailable?: boolean;
    pendingEditorReleaseId?: string | null;
    pages: SitePageRecord[];
    redirects: SiteRedirectRecord[];
    media: SiteMediaAsset[];
    releases: SiteReleaseRecord[];
  }>;
  createAdminPage(input: {
    slug: string;
    title?: string;
    navLabel?: string;
    template?: 'blank' | 'features' | 'apply';
  }): Promise<{
    page: SitePageRecord;
    revisions: SitePageRevisionRecord[];
    pages: SitePageRecord[];
  }>;
  getAdminPageDetail(pageId: string): Promise<{
    page: SitePageRecord;
    revisions: SitePageRevisionRecord[];
  }>;
  updateAdminPage(
    pageId: string,
    payload: Record<string, unknown>,
  ): Promise<{
    page?: SitePageRecord;
    revisions?: SitePageRevisionRecord[];
    pages: SitePageRecord[];
    redirects?: SiteRedirectRecord[];
  }>;
  deleteAdminPage(pageId: string): Promise<{ ok: boolean; pages: SitePageRecord[] }>;
  updateAdminSiteLayout(patch: {
    theme?: Partial<SiteDocument['theme']>;
    layout?: Partial<SiteDocument['layout']>;
    sharedSections?: SiteDocument['sharedSections'];
  }): Promise<{ site: SiteDocument; siteDraftRevision: number }>;
  upsertAdminRedirect(input: {
    fromPath: string;
    toPath: string;
    statusCode?: 301 | 302;
  }): Promise<{ redirects: SiteRedirectRecord[] }>;
  deleteAdminRedirect(fromPath: string): Promise<{ redirects: SiteRedirectRecord[] }>;
  uploadAdminSiteMedia(input: {
    name: string;
    filename: string;
    dataUri: string;
    altDefault?: string;
    decorative?: boolean;
  }): Promise<{ asset: SiteMediaAsset; media: SiteMediaAsset[] }>;
  deleteAdminSiteMedia(mediaId: string): Promise<{ ok: boolean; media: SiteMediaAsset[] }>;
  publishAdminRelease(input?: {
    pageIds?: string[];
    idempotencyKey?: string;
    expectedParentReleaseId?: string | null;
    expectedPageDraftRevision?: number;
  }): Promise<{
    ok: boolean;
    deduplicated?: boolean;
    release: SiteReleaseRecord;
    releases: SiteReleaseRecord[];
    pages: SitePageRecord[];
  }>;
  rollbackAdminRelease(releaseId: string): Promise<{
    ok: boolean;
    release: SiteReleaseRecord;
    releases: SiteReleaseRecord[];
    pages: SitePageRecord[];
  }>;
  publishAdminPageStep?(releaseId: string): Promise<{ pending: boolean; phase: string }>;
  activateAdminRelease(releaseId: string): Promise<{ ok: boolean; release: SiteReleaseRecord; releases: SiteReleaseRecord[] }>;
  exportAdminSiteArchive(releaseId?: string): Promise<Record<string, unknown>>;
  importAdminSiteArchive(archive: Record<string, unknown>): Promise<{
    ok: boolean;
    pages: SitePageRecord[];
    site: SiteDocument;
  }>;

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
    patch: Partial<GuildAppearanceSettings> & {
      botNickname?: string | null;
      botProfile?: {
        nick?: string | null;
        bio?: string | null;
        avatarDataUri?: string | null;
        bannerDataUri?: string | null;
        avatarAssetId?: string | null;
        bannerAssetId?: string | null;
      };
    },
  ): Promise<GuildAppearanceResponse>;
  resetGuildAppearance(guildId: string): Promise<GuildAppearanceResponse>;

  // Embed Studio, Webhooks, Sender Profiles & Media
  getEmbedsWorkspace(guildId: string): Promise<EmbedsWorkspaceResponse>;
  createEmbedTemplate(
    guildId: string,
    input: {
      name: string;
      description?: string | null;
      category?: EmbedTemplateCategory;
      messageMode?: EmbedMessageMode;
      payload?: EmbedMessageDraft;
      sampleVars?: TemplateSampleVariables;
      publishInitialRevision?: boolean;
    },
  ): Promise<{ template: EmbedTemplateRecord; templates: EmbedTemplateRecord[] }>;
  updateEmbedTemplate(
    guildId: string,
    templateId: string,
    patch: {
      name?: string;
      description?: string | null;
      category?: EmbedTemplateCategory;
      messageMode?: EmbedMessageMode;
      draftPayload?: EmbedMessageDraft;
      draftSampleVars?: TemplateSampleVariables;
      archived?: boolean;
    },
  ): Promise<{ template: EmbedTemplateRecord; templates: EmbedTemplateRecord[] }>;
  publishTemplateRevision(
    guildId: string,
    templateId: string,
    input?: {
      changeNote?: string;
      messageMode?: EmbedMessageMode;
      draftPayload?: EmbedMessageDraft;
      draftSampleVars?: TemplateSampleVariables;
    },
  ): Promise<{
    template: EmbedTemplateRecord;
    revision: EmbedTemplateRevision;
    templates: EmbedTemplateRecord[];
  }>;
  duplicateEmbedTemplate(
    guildId: string,
    templateId: string,
  ): Promise<{ template: EmbedTemplateRecord; templates: EmbedTemplateRecord[] }>;
  exportEmbedTemplate(guildId: string, templateId: string): Promise<Record<string, unknown>>;
  publishEmbedToDiscord(
    guildId: string,
    input: StudioPublishInput,
  ): Promise<{
    ok: boolean;
    deduplicated?: boolean;
    error?: string;
    code?: string;
    publication: EmbedPublicationRecord | null;
    publications: EmbedPublicationRecord[];
  }>;
  editEmbedPublication(
    guildId: string,
    publicationId: string,
    input?: { revisionId?: string; variables?: TemplateSampleVariables },
  ): Promise<{ ok: boolean; error?: string; code?: string; publication: EmbedPublicationRecord | null; publications: EmbedPublicationRecord[] }>;
  deleteEmbedPublication(
    guildId: string,
    publicationId: string,
  ): Promise<{ ok: boolean; publication: EmbedPublicationRecord; publications: EmbedPublicationRecord[] }>;
  reconcileEmbedPublication(
    guildId: string,
    publicationId: string,
  ): Promise<{ ok: boolean; publications: EmbedPublicationRecord[] }>;
  scheduleEmbedPublication(
    guildId: string,
    input: {
      templateId: string;
      revisionId?: string | null;
      channelId: string;
      channelName: string;
      threadId?: string | null;
      senderMode: PublishSenderMode;
      webhookId?: string | null;
      senderProfileId?: string | null;
      allowedRoleIds?: string[];
      timezone: string;
      nextRunAt: string;
      recurrence: 'once' | 'daily' | 'weekly';
    },
  ): Promise<{ ok: boolean; scheduledJobs: ScheduledPublicationRecord[] }>;
  updateScheduledPublication(
    guildId: string,
    jobId: string,
    status: 'paused' | 'scheduled',
  ): Promise<{ ok: boolean; scheduledJobs: ScheduledPublicationRecord[] }>;
  deleteScheduledPublication(
    guildId: string,
    jobId: string,
  ): Promise<{ ok: boolean; scheduledJobs: ScheduledPublicationRecord[] }>;
  createManagedWebhook(
    guildId: string,
    input: { channelId: string; name: string; avatarDataUri?: string | null },
  ): Promise<{ webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] }>;
  verifyExistingWebhook(
    guildId: string,
    input: { webhookUrl: string; label?: string },
  ): Promise<{ webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] }>;
  updateWebhook(
    guildId: string,
    webhookId: string,
    patch: { name?: string; status?: 'active' | 'disabled'; rotateTokenUrl?: string; avatarDataUri?: string },
  ): Promise<{ webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] }>;
  deleteWebhook(
    guildId: string,
    webhookId: string,
  ): Promise<{ ok: boolean; webhooks: GuildWebhookRecord[] }>;
  saveSenderProfile(
    guildId: string,
    input: { id?: string; name: string; avatarUrl?: string | null; defaultWebhookId?: string | null },
  ): Promise<{ profile: SenderProfileRecord; senderProfiles: SenderProfileRecord[] }>;
  deleteSenderProfile(
    guildId: string,
    profileId: string,
  ): Promise<{ ok: boolean; senderProfiles: SenderProfileRecord[] }>;
  uploadGuildMedia(
    guildId: string,
    input: {
      name: string;
      kind: GuildMediaAssetKind;
      sourceType: 'external_url' | 'uploaded' | 'generated_card';
      externalUrl?: string;
      dataUri?: string;
      cardConfig?: Record<string, unknown>;
    },
  ): Promise<{ asset: GuildMediaAsset; mediaAssets: GuildMediaAsset[] }>;
  deleteGuildMedia(
    guildId: string,
    assetId: string,
  ): Promise<{ ok: boolean; mediaAssets: GuildMediaAsset[] }>;

  // Social Alerts
  getSocialWorkspace(guildId: string): Promise<SocialWorkspaceResponse>;
  getNetworkSocialDestinations?(guildId: string, ruleId: string): Promise<import('../../shared/network-social-alerts').NetworkSocialWorkspace>;
  getNetworkSocialOptions?(guildId: string, ruleId: string, targetId: string): Promise<import('../../shared/network-social-alerts').NetworkSocialOptions>;
  saveNetworkSocialDestination?(guildId: string, ruleId: string, input: import('../../shared/network-social-alerts').NetworkSocialSave): Promise<import('../../shared/network-social-alerts').NetworkSocialDestination>;
  pauseNetworkSocialDestination?(guildId: string, ruleId: string, targetId: string): Promise<void>;
  createSocialRule(
    guildId: string,
    input: {
      provider: SocialProviderId;
      sourceInput: string;
      name?: string;
      eventTypes?: string[];
      channelId: string;
      channelName?: string;
      threadId?: string | null;
      templateId?: string;
      revisionId?: string | null;
      message?: import('../../shared/types').SocialAlertMessage;
      senderMode: PublishSenderMode;
      webhookId?: string | null;
      youtubeSenderName?: import('../../shared/types').YouTubeSenderName;
      senderProfileId?: string | null;
      senderNameOverride?: string | null;
      senderAvatarOverride?: string | null;
      allowRoleMentions?: string[];
      authorFilter?: string | null;
      keywordFilters?: string[];
      cooldownSeconds?: number;
      offlineEditEnabled?: boolean;
    },
  ): Promise<{ rule: SocialAlertRuleRecord; rules: SocialAlertRuleRecord[] }>;
  updateSocialRule(
    guildId: string,
    ruleId: string,
    patch: Partial<{
      name: string;
      enabled: boolean;
      channelId: string;
      channelName: string;
      templateId: string;
      revisionId: string;
      message: import('../../shared/types').SocialAlertMessage;
      senderMode: PublishSenderMode;
      webhookId: string | null;
      youtubeSenderName: import('../../shared/types').YouTubeSenderName;
      senderProfileId: string | null;
      cooldownSeconds: number;
      offlineEditEnabled: boolean;
      authorFilter: string | null;
      keywordFilters: string[];
      allowRoleMentions: string[];
    }>,
  ): Promise<{ rule: SocialAlertRuleRecord; rules: SocialAlertRuleRecord[] }>;
  deleteSocialRule(
    guildId: string,
    ruleId: string,
  ): Promise<{ ok: boolean; rules: SocialAlertRuleRecord[] }>;
  getYouTubeUploads?(guildId: string, ruleId: string): Promise<YouTubeUploadList>;
  getSocialDeliveries?(guildId: string, page: number, provider?: SocialProviderId, includeRemoved?: boolean): Promise<SocialDeliveryPage>;
  getSocialDeliveryMessage?(guildId: string, deliveryId: string): Promise<SocialDeliveryMessageDetails>;
  refreshSocialDeliveryMessage?(guildId: string, deliveryId: string): Promise<SocialDeliveryRefreshResult>;
  updateSocialDeliveryMessage?(guildId: string, deliveryId: string, message: SocialAlertMessage): Promise<SocialDeliveryMessageDetails>;
  removeSocialDeliveryMessages?(guildId: string, ids: string[]): Promise<SocialDeliveryRemoveResult>;
  deleteSocialDeliveryMessage?(guildId: string, deliveryId: string): Promise<{ ok: boolean; deliveries: SocialAlertDeliveryRecord[] }>;
  sendYouTubeUpload?(guildId: string, ruleId: string, input: YouTubeUploadSendInput): Promise<YouTubeUploadSendResult>;
  testSocialRule(
    guildId: string,
    ruleId: string,
  ): Promise<{ ok: boolean; rules: SocialAlertRuleRecord[]; deliveries: SocialAlertDeliveryRecord[] }>;
  checkSocialRuleNow(
    guildId: string,
    ruleId: string,
  ): Promise<{ ok: boolean; message: string; rules: SocialAlertRuleRecord[]; deliveries: SocialAlertDeliveryRecord[] }>;

  signOut(scope?: 'account'): Promise<void>;
}
