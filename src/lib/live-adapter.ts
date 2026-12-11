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
import { AdapterError, type IntendantAdapter } from './data-adapter';
import { parseError, readGuildWithRetry } from './guild-read-retry';
import { sanitizeAppReturnPath } from './routing';

export class LiveWorkerAdapter implements IntendantAdapter {
  readonly mode = 'live' as const;
  readonly signInUrl = '/api/auth/login';
  private csrfToken: string | null = null;
  private readonly inFlightGuildReads = new Map<string, Promise<unknown>>();

  private readGuild<T>(path: string, read: (response: Response) => Promise<T>): Promise<T> {
    // Identical UI reads are safe to share while in flight. Never reuse an earlier authority result.
    const active = this.inFlightGuildReads.get(path);
    if (active) return active as Promise<T>;
    const request = readGuildWithRetry(path, read).finally(() => {
      this.inFlightGuildReads.delete(path);
    });
    this.inFlightGuildReads.set(path, request);
    return request;
  }

  private jsonHeaders(withBody = false): Record<string, string> {
    const h: Record<string, string> = {
      Accept: 'application/json',
      'X-CSRF-Token': this.csrfToken ?? '',
    };
    if (withBody) h['Content-Type'] = 'application/json';
    return h;
  }

  buildSignInUrl(returnTo?: string): string {
    const safe = sanitizeAppReturnPath(returnTo);
    if (safe === '/') return '/api/auth/login';
    return `/api/auth/login?returnTo=${encodeURIComponent(safe)}`;
  }

  async getSession(options?: { includePendingCount?: boolean }): Promise<SessionResponse> {
    const query = options?.includePendingCount ? '?includePendingCount=1' : '';
    const resp = await fetch(`/api/auth/session${query}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw await parseError(resp);
    }
    const data = (await resp.json()) as SessionResponse;
    this.csrfToken = data.csrfToken;
    return data;
  }

  async getPublicSite(): Promise<SitePublicProjection> {
    const resp = await fetch('/api/site/public', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as SitePublicProjection;
  }

  async getAccessStatus(options?: { includeGuilds?: boolean; includeHistory?: boolean }): Promise<{
    history?: SiteApplicationHistoryEntry[];
    access: SiteAccessStatusSnapshot;
    guildOptions?: Array<{ id: string; name: string; authority: string }>;
  }> {
    const query = new URLSearchParams();
    if (options?.includeGuilds) query.set('includeGuilds', '1');
    if (options?.includeHistory) query.set('includeHistory', '1');
    const resp = await fetch(`/api/access/status${query.size ? '?' + query : ''}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      history?: SiteApplicationHistoryEntry[];
      access: SiteAccessStatusSnapshot;
      guildOptions?: Array<{ id: string; name: string; authority: string }>;
    };
  }

  async submitAccessApplication(input: {
    purpose: string;
    selectedGuildId?: string | null;
    notes?: string | null;
    turnstileToken?: string;
    ownerTest?: boolean;
  }): Promise<{ ok: boolean; deduplicated?: boolean; access: SiteAccessStatusSnapshot }> {
    const resp = await fetch('/api/access/apply', {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; deduplicated?: boolean; access: SiteAccessStatusSnapshot };
  }

  async getAdminOverview(): Promise<{
    readiness: SiteAdminCutoverReadiness;
    ownerProfile: SiteOwnerPublicProfile;
    reapplyCooldownHours: number;
  }> {
    const resp = await fetch('/api/admin/overview', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      readiness: SiteAdminCutoverReadiness;
      ownerProfile: SiteOwnerPublicProfile;
      reapplyCooldownHours: number;
    };
  }

  async updateAdminCutover(gateEnabled: boolean): Promise<{ readiness: SiteAdminCutoverReadiness }> {
    const resp = await fetch('/api/admin/access/cutover', {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify({ gateEnabled }),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { readiness: SiteAdminCutoverReadiness };
  }

  async updateAdminOwnerProfile(
    patch: Partial<SiteOwnerPublicProfile> & { syncFromSession?: boolean },
  ): Promise<{ ownerProfile: SiteOwnerPublicProfile }> {
    const resp = await fetch('/api/admin/owner-profile', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(patch),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ownerProfile: SiteOwnerPublicProfile };
  }

  async listAdminServers(options?: { q?: string; page?: number }): Promise<{
    servers: SiteAdminServerRow[];
    total: number;
    page: number;
    pageSize: number;
    complete: boolean;
    rateLimited: boolean;
    error: string | null;
  }> {
    const qs = new URLSearchParams();
    if (options?.q) qs.set('q', options.q);
    if (options?.page && options.page > 1) qs.set('page', String(options.page));
    const query = qs.toString();
    const resp = await fetch(`/api/admin/servers${query ? `?${query}` : ''}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      servers: SiteAdminServerRow[];
      total: number;
      page: number;
      pageSize: number;
      complete: boolean;
      rateLimited: boolean;
      error: string | null;
    };
  }

  async inspectAdminServer(guildId: string): Promise<{
    server: SiteAdminServerRow;
    summary: string;
    roleHierarchy: { highestBotRoleName: string | null; highestServerRoleName: string | null; rolesAboveBot: number } | null;
    permissions: unknown;
  }> {
    const resp = await fetch(`/api/admin/servers/${encodeURIComponent(guildId)}/inspect`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      server: SiteAdminServerRow;
      summary: string;
      roleHierarchy: { highestBotRoleName: string | null; highestServerRoleName: string | null; rolesAboveBot: number } | null;
      permissions: unknown;
    };
  }

  async listAdminApplications(options?: { status?: string; q?: string; page?: number }): Promise<{
    applications: SiteAccessApplicationRecord[];
    counts: Record<string, number>;
    total: number;
    page: number;
    pageSize: number;
  }> {
    const qs = new URLSearchParams();
    if (options?.status && options.status !== 'all') qs.set('status', options.status);
    if (options?.q) qs.set('q', options.q);
    if (options?.page && options.page > 1) qs.set('page', String(options.page));
    const query = qs.toString();
    const resp = await fetch(`/api/admin/access/applications${query ? `?${query}` : ''}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      applications: SiteAccessApplicationRecord[];
      counts: Record<string, number>;
      total: number;
      page: number;
      pageSize: number;
    };
  }

  async decideAdminApplication(
    applicationId: string,
    input: {
      decision: 'approve' | 'deny' | 'revoke' | 'reopen';
      expectedRevision?: number;
      internalNote?: string | null;
      publicReason?: string | null;
      allowReapply?: boolean;
      cooldownHours?: number;
    },
  ): Promise<{ ok: boolean; application: SiteAccessApplicationRecord; discordSyncError: string | null }> {
    const resp = await fetch(`/api/admin/access/applications/${encodeURIComponent(applicationId)}/decide`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; application: SiteAccessApplicationRecord; discordSyncError: string | null };
  }

  async retryAdminApplicationNotify(
    applicationId: string,
    reconcileConfirm = false,
  ): Promise<{
    ok: boolean;
    deliveryStatus: string;
    error: string | null;
    application: SiteAccessApplicationRecord | null;
  }> {
    const resp = await fetch(`/api/admin/access/applications/${encodeURIComponent(applicationId)}/retry-notify`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify({ reconcileConfirm }),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      ok: boolean;
      deliveryStatus: string;
      error: string | null;
      application: SiteAccessApplicationRecord | null;
    };
  }

  async deleteAdminApplication(applicationId: string, expectedRevision: number): Promise<{ ok: boolean }> {
    const resp = await fetch(`/api/admin/access/applications/${encodeURIComponent(applicationId)}`, {
      method: 'DELETE', credentials: 'same-origin', headers: this.jsonHeaders(true), body: JSON.stringify({ expectedRevision }),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean };
  }

  async redactAdminApplicationSnapshot(
    applicationId: string,
  ): Promise<{ ok: boolean; application: SiteAccessApplicationRecord | null }> {
    const resp = await fetch(`/api/admin/access/applications/${encodeURIComponent(applicationId)}/redact-snapshot`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; application: SiteAccessApplicationRecord | null };
  }

  async listAdminUsers(options?: { status?: string; q?: string }): Promise<{ users: SiteAccessGrantRecord[] }> {
    const qs = new URLSearchParams();
    if (options?.status && options.status !== 'all') qs.set('status', options.status);
    if (options?.q) qs.set('q', options.q);
    const query = qs.toString();
    const resp = await fetch(`/api/admin/access/users${query ? `?${query}` : ''}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { users: SiteAccessGrantRecord[] };
  }

  async allowlistAdminUser(input: {
    userId: string;
    internalNote?: string | null;
  }): Promise<{ ok: boolean; discordReadbackVerified: boolean; user: SiteAccessGrantRecord }> {
    const resp = await fetch('/api/admin/access/users', {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; discordReadbackVerified: boolean; user: SiteAccessGrantRecord };
  }

  async revokeAdminUser(
    userId: string,
    input?: { internalNote?: string | null; publicReason?: string | null },
  ): Promise<{ ok: boolean; user: SiteAccessGrantRecord; discordSyncError: string | null }> {
    const resp = await fetch(`/api/admin/access/users/${encodeURIComponent(userId)}/revoke`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input ?? {}),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; user: SiteAccessGrantRecord; discordSyncError: string | null };
  }

  async getAdminNotificationChannels(guildId: string): Promise<{
    channels: Array<{
      id: string;
      name: string;
      type: number;
      parentId: string | null;
      privacyStatus: 'private' | 'public_warning';
    }>;
  }> {
    const resp = await fetch(`/api/admin/access/notifications/channels?guildId=${encodeURIComponent(guildId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      channels: Array<{
        id: string;
        name: string;
        type: number;
        parentId: string | null;
        privacyStatus: 'private' | 'public_warning';
      }>;
    };
  }

  async getAdminNotifications(): Promise<{
    config: SiteNotificationConfig;
    recentDeliveries: SiteAccessNotificationDeliveryRecord[];
  }> {
    const resp = await fetch('/api/admin/access/notifications', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      config: SiteNotificationConfig;
      recentDeliveries: SiteAccessNotificationDeliveryRecord[];
    };
  }

  async updateAdminNotifications(input: {
    guildId: string;
    guildName?: string | null;
    channelId: string;
    channelName?: string | null;
    privacyAcknowledged?: boolean;
    template?: SiteReviewCardTemplate;
  }): Promise<{ ok: boolean; config: SiteNotificationConfig }> {
    const resp = await fetch('/api/admin/access/notifications', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; config: SiteNotificationConfig };
  }

  async sendAdminTestNotification(): Promise<{
    ok: boolean;
    messageId: string | null;
    messageUrl: string | null;
  }> {
    const resp = await fetch('/api/admin/access/notifications/test', {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      ok: boolean;
      messageId: string | null;
      messageUrl: string | null;
    };
  }

  async getAdminPagesWorkspace(): Promise<{
    site: SiteDocument;
    siteDraftRevision: number;
    liveReleaseId: string | null;
    directPublishingAvailable?: boolean;
    pendingEditorReleaseId?: string | null;
    pages: SitePageRecord[];
    redirects: SiteRedirectRecord[];
    media: SiteMediaAsset[];
    releases: SiteReleaseRecord[];
  }> {
    const resp = await fetch('/api/admin/pages', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      site: SiteDocument;
      siteDraftRevision: number;
      liveReleaseId: string | null;
      pages: SitePageRecord[];
      redirects: SiteRedirectRecord[];
      media: SiteMediaAsset[];
      releases: SiteReleaseRecord[];
    };
  }

  async createAdminPage(input: {
    slug: string;
    title?: string;
    navLabel?: string;
    template?: 'blank' | 'features' | 'apply';
  }): Promise<{
    page: SitePageRecord;
    revisions: SitePageRevisionRecord[];
    pages: SitePageRecord[];
  }> {
    const resp = await fetch('/api/admin/pages', {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      page: SitePageRecord;
      revisions: SitePageRevisionRecord[];
      pages: SitePageRecord[];
    };
  }

  async getAdminPageDetail(pageId: string): Promise<{
    page: SitePageRecord;
    revisions: SitePageRevisionRecord[];
  }> {
    const resp = await fetch(`/api/admin/pages/${encodeURIComponent(pageId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { page: SitePageRecord; revisions: SitePageRevisionRecord[] };
  }

  async updateAdminPage(
    pageId: string,
    payload: Record<string, unknown>,
  ): Promise<{
    page?: SitePageRecord;
    revisions?: SitePageRevisionRecord[];
    pages: SitePageRecord[];
    redirects?: SiteRedirectRecord[];
  }> {
    const resp = await fetch(`/api/admin/pages/${encodeURIComponent(pageId)}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(payload),
    });
    if (resp.status === 409) {
      const errJson = (await resp.json().catch(() => null)) as { error?: string; code?: string } | null;
      throw new AdapterError(409, 'REVISION_CONFLICT', errJson?.error ?? 'Page modified elsewhere.');
    }
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      page?: SitePageRecord;
      revisions?: SitePageRevisionRecord[];
      pages: SitePageRecord[];
      redirects?: SiteRedirectRecord[];
    };
  }

  async deleteAdminPage(pageId: string): Promise<{ ok: boolean; pages: SitePageRecord[] }> {
    const resp = await fetch(`/api/admin/pages/${encodeURIComponent(pageId)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: this.jsonHeaders(),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; pages: SitePageRecord[] };
  }

  async updateAdminSiteLayout(patch: {
    theme?: Partial<SiteDocument['theme']>;
    layout?: Partial<SiteDocument['layout']>;
    sharedSections?: SiteDocument['sharedSections'];
  }): Promise<{ site: SiteDocument; siteDraftRevision: number }> {
    const resp = await fetch('/api/admin/pages/site', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(patch),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { site: SiteDocument; siteDraftRevision: number };
  }

  async upsertAdminRedirect(input: {
    fromPath: string;
    toPath: string;
    statusCode?: 301 | 302;
  }): Promise<{ redirects: SiteRedirectRecord[] }> {
    const resp = await fetch('/api/admin/pages/redirects', {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { redirects: SiteRedirectRecord[] };
  }

  async deleteAdminRedirect(fromPath: string): Promise<{ redirects: SiteRedirectRecord[] }> {
    const resp = await fetch('/api/admin/pages/redirects', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify({ fromPath }),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { redirects: SiteRedirectRecord[] };
  }

  async uploadAdminSiteMedia(input: {
    name: string;
    filename: string;
    dataUri: string;
    altDefault?: string;
    decorative?: boolean;
  }): Promise<{ asset: SiteMediaAsset; media: SiteMediaAsset[] }> {
    const resp = await fetch('/api/admin/pages/media', {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { asset: SiteMediaAsset; media: SiteMediaAsset[] };
  }

  async deleteAdminSiteMedia(mediaId: string): Promise<{ ok: boolean; media: SiteMediaAsset[] }> {
    const resp = await fetch(`/api/admin/pages/media/${encodeURIComponent(mediaId)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: this.jsonHeaders(),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; media: SiteMediaAsset[] };
  }

  async publishAdminRelease(input?: {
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
  }> {
    const resp = await fetch('/api/admin/pages/releases', {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input ?? {}),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      ok: boolean;
      deduplicated?: boolean;
      release: SiteReleaseRecord;
      releases: SiteReleaseRecord[];
      pages: SitePageRecord[];
    };
  }

  async rollbackAdminRelease(releaseId: string): Promise<{
    ok: boolean;
    release: SiteReleaseRecord;
    releases: SiteReleaseRecord[];
    pages: SitePageRecord[];
  }> {
    const resp = await fetch(`/api/admin/pages/releases/${encodeURIComponent(releaseId)}/rollback`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      ok: boolean;
      release: SiteReleaseRecord;
      releases: SiteReleaseRecord[];
      pages: SitePageRecord[];
    };
  }

  async publishAdminPageStep(releaseId: string): Promise<{ pending: boolean; phase: string }> {
    const resp = await fetch('/api/admin/pages/releases/' + encodeURIComponent(releaseId) + '/publish', {
      method: 'POST', credentials: 'same-origin', headers: this.jsonHeaders(),
    });
    if (!resp.ok) throw await parseError(resp);
    return await resp.json() as { pending: boolean; phase: string };
  }

  async activateAdminRelease(releaseId: string): Promise<{ ok: boolean; release: SiteReleaseRecord; releases: SiteReleaseRecord[] }> {
    for (let step = 0; step < 128; step++) {
      const resp = await fetch(`/api/admin/pages/releases/${encodeURIComponent(releaseId)}/activate`, {
        method: 'POST', credentials: 'same-origin', headers: this.jsonHeaders(),
      });
      if (!resp.ok) throw await parseError(resp);
      const result = await resp.json() as { ok: boolean; pending?: boolean; release: SiteReleaseRecord; releases: SiteReleaseRecord[] };
      if (!result.pending) return result;
    }
    throw new AdapterError(409, 'UNKNOWN', 'Verification paused after its request budget. Resume this release to continue.');
  }

  async exportAdminSiteArchive(releaseId?: string): Promise<Record<string, unknown>> {
    const query = releaseId ? `?releaseId=${encodeURIComponent(releaseId)}` : '';
    const resp = await fetch(`/api/admin/pages/export${query}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as Record<string, unknown>;
  }

  async importAdminSiteArchive(archive: Record<string, unknown>): Promise<{
    ok: boolean;
    pages: SitePageRecord[];
    site: SiteDocument;
  }> {
    const resp = await fetch('/api/admin/pages/import', {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(archive),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; pages: SitePageRecord[]; site: SiteDocument };
  }

  async getInstallUrls(guildId?: string): Promise<InstallUrlsResponse> {
    const query = guildId ? `?guildId=${encodeURIComponent(guildId)}` : '';
    const resp = await fetch(`/api/install-url${query}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as InstallUrlsResponse;
  }

  async listGuilds(serverId?: string): Promise<GuildSummary[]> {
    const query = serverId ? '?serverId=' + encodeURIComponent(serverId) : '';
    return this.readGuild('/api/guilds' + query, async (response) => {
      const data = await response.json() as { guilds: GuildSummary[] };
      return data.guilds;
    });
  }

  async getGuildDetail(guildId: string): Promise<GuildDetail> {
    return this.readGuild('/api/guilds/' + encodeURIComponent(guildId), async (response) => await response.json() as GuildDetail);
  }

  async getGuildRoles(guildId: string): Promise<GuildRolesResponse> {
    return this.readGuild('/api/guilds/' + encodeURIComponent(guildId) + '/roles', async (response) => await response.json() as GuildRolesResponse);
  }

  async refreshDiagnostics(guildId: string): Promise<GuildDetail> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/diagnostics/refresh`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as GuildDetail;
  }

  async setDiagnosticsEnabled(
    guildId: string,
    enabled: boolean,
  ): Promise<GuildDetail> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/settings`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify({ diagnosticsEnabled: enabled }),
    });
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as GuildDetail;
  }

  async acknowledgeIssue(
    guildId: string,
    issueId: string,
  ): Promise<{ issue: GuildIssue; issues: GuildIssue[]; auditEvents: AuditRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/issues/${encodeURIComponent(issueId)}/acknowledge`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as {
      issue: GuildIssue;
      issues: GuildIssue[];
      auditEvents: AuditRecord[];
    };
  }

  async reopenIssue(
    guildId: string,
    issueId: string,
  ): Promise<{ issue: GuildIssue; issues: GuildIssue[]; auditEvents: AuditRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/issues/${encodeURIComponent(issueId)}/reopen`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as {
      issue: GuildIssue;
      issues: GuildIssue[];
      auditEvents: AuditRecord[];
    };
  }

  async getDiscordAuditLog(guildId: string): Promise<DiscordNativeAuditResponse> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/discord-audit-log`,
      {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as DiscordNativeAuditResponse;
  }

  async getNotificationsWorkspace(guildId: string): Promise<NotificationsWorkspaceResponse> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/notifications`,
      {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as NotificationsWorkspaceResponse;
  }

  async updateNotificationPreferences(
    guildId: string,
    patch: Partial<NotificationPreferences>,
  ): Promise<{ preferences: NotificationPreferences }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/notifications/preferences`,
      {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: this.jsonHeaders(true),
        body: JSON.stringify(patch),
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as { preferences: NotificationPreferences };
  }

  async markNotificationRead(
    guildId: string,
    notificationId: string,
  ): Promise<{ ok: boolean; unreadCount: number }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/notifications/${encodeURIComponent(notificationId)}/read`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as { ok: boolean; unreadCount: number };
  }

  async sendStaffNotification(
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
  }> {
    const path = category === 'test' ? 'notifications/test' : 'notifications/deliver';
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(payload ?? {}),
    });

    if (resp.status === 502 || resp.status === 429) {
      try {
        const body = (await resp.json()) as {
          ok?: boolean;
          status?: string;
          error?: string;
          deliveries?: NotificationDeliveryRecord[];
        };
        if (Array.isArray(body.deliveries)) {
          return {
            ok: false,
            status: body.status,
            error: body.error,
            deliveries: body.deliveries,
          };
        }
      } catch {
        // Fall through
      }
    }

    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as {
      ok: boolean;
      status?: string;
      messageId?: string;
      error?: string;
      deliveries: NotificationDeliveryRecord[];
    };
  }

  async getGuildMembers(
    guildId: string,
    options?: { limit?: number; after?: string | null },
  ): Promise<GuildMembersResponse> {
    const params = new URLSearchParams();
    if (options?.limit) params.set('limit', String(options.limit));
    if (options?.after) params.set('after', options.after);
    const qs = params.toString();
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/members${qs ? `?${qs}` : ''}`,
      {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as GuildMembersResponse;
  }

  async getMemberChannelAccess(
    guildId: string,
    memberId: string,
    channelId: string,
  ): Promise<MemberChannelAccessResponse> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(memberId)}/access?channelId=${encodeURIComponent(channelId)}`,
      {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as MemberChannelAccessResponse;
  }

  async getGuildAppearance(guildId: string): Promise<GuildAppearanceResponse> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/appearance`,
      {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as GuildAppearanceResponse;
  }

  async updateGuildAppearance(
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
  ): Promise<GuildAppearanceResponse> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/appearance`,
      {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: this.jsonHeaders(true),
        body: JSON.stringify(patch),
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as GuildAppearanceResponse;
  }

  async resetGuildAppearance(guildId: string): Promise<GuildAppearanceResponse> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/appearance/reset`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as GuildAppearanceResponse;
  }

  // --- Embed Studio, Webhooks & Media ---

  async getEmbedsWorkspace(guildId: string): Promise<EmbedsWorkspaceResponse> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/embeds`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as EmbedsWorkspaceResponse;
  }

  async createEmbedTemplate(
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
  ): Promise<{ template: EmbedTemplateRecord; templates: EmbedTemplateRecord[] }> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/embeds/templates`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { template: EmbedTemplateRecord; templates: EmbedTemplateRecord[] };
  }

  async updateEmbedTemplate(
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
  ): Promise<{ template: EmbedTemplateRecord; templates: EmbedTemplateRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/embeds/templates/${encodeURIComponent(templateId)}`,
      {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: this.jsonHeaders(true),
        body: JSON.stringify(patch),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { template: EmbedTemplateRecord; templates: EmbedTemplateRecord[] };
  }

  async publishTemplateRevision(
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
  }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/embeds/templates/${encodeURIComponent(templateId)}/publish-revision`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: this.jsonHeaders(true),
        body: JSON.stringify(input ?? {}),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      template: EmbedTemplateRecord;
      revision: EmbedTemplateRevision;
      templates: EmbedTemplateRecord[];
    };
  }

  async duplicateEmbedTemplate(
    guildId: string,
    templateId: string,
  ): Promise<{ template: EmbedTemplateRecord; templates: EmbedTemplateRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/embeds/templates/${encodeURIComponent(templateId)}/duplicate`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { template: EmbedTemplateRecord; templates: EmbedTemplateRecord[] };
  }

  async exportEmbedTemplate(guildId: string, templateId: string): Promise<Record<string, unknown>> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/embeds/templates/${encodeURIComponent(templateId)}/export`,
      {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as Record<string, unknown>;
  }

  async publishEmbedToDiscord(
    guildId: string,
    input: StudioPublishInput,
  ): Promise<{
    ok: boolean;
    deduplicated?: boolean;
    error?: string;
    code?: string;
    publication: EmbedPublicationRecord | null;
    publications: EmbedPublicationRecord[];
  }> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/embeds/publish`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (resp.status === 502 || resp.status === 429 || resp.status === 409) {
      try {
        const body = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          code?: string;
          publication?: EmbedPublicationRecord | null;
          publications?: EmbedPublicationRecord[];
        };
        if (Array.isArray(body.publications)) {
          return {
            ok: false,
            error: body.error,
            code: body.code,
            publication: body.publication ?? null,
            publications: body.publications,
          };
        }
      } catch {
        // Fall through
      }
    }
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      ok: boolean;
      deduplicated?: boolean;
      publication: EmbedPublicationRecord | null;
      publications: EmbedPublicationRecord[];
    };
  }

  async editEmbedPublication(
    guildId: string,
    publicationId: string,
    input?: { revisionId?: string; variables?: TemplateSampleVariables },
  ): Promise<{
    ok: boolean;
    error?: string;
    code?: string;
    publication: EmbedPublicationRecord | null;
    publications: EmbedPublicationRecord[];
  }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/embeds/publications/${encodeURIComponent(publicationId)}`,
      {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: this.jsonHeaders(true),
        body: JSON.stringify(input ?? {}),
      },
    );
    if (resp.status === 409 || resp.status === 502) {
      try {
        const body = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          code?: string;
          publication?: EmbedPublicationRecord | null;
          publications?: EmbedPublicationRecord[];
        };
        if (Array.isArray(body.publications)) {
          return {
            ok: false,
            error: body.error,
            code: body.code,
            publication: body.publication ?? null,
            publications: body.publications,
          };
        }
      } catch {
        // Fall through
      }
    }
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      ok: boolean;
      publication: EmbedPublicationRecord | null;
      publications: EmbedPublicationRecord[];
    };
  }

  async deleteEmbedPublication(
    guildId: string,
    publicationId: string,
  ): Promise<{ ok: boolean; publication: EmbedPublicationRecord; publications: EmbedPublicationRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/embeds/publications/${encodeURIComponent(publicationId)}`,
      {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      ok: boolean;
      publication: EmbedPublicationRecord;
      publications: EmbedPublicationRecord[];
    };
  }

  async reconcileEmbedPublication(
    guildId: string,
    publicationId: string,
  ): Promise<{ ok: boolean; publications: EmbedPublicationRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/embeds/publications/${encodeURIComponent(publicationId)}/reconcile`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; publications: EmbedPublicationRecord[] };
  }

  async scheduleEmbedPublication(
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
  ): Promise<{ ok: boolean; scheduledJobs: ScheduledPublicationRecord[] }> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/embeds/schedule`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; scheduledJobs: ScheduledPublicationRecord[] };
  }

  async updateScheduledPublication(
    guildId: string,
    jobId: string,
    status: 'paused' | 'scheduled',
  ): Promise<{ ok: boolean; scheduledJobs: ScheduledPublicationRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/embeds/schedule/${encodeURIComponent(jobId)}`,
      {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: this.jsonHeaders(true),
        body: JSON.stringify({ status }),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; scheduledJobs: ScheduledPublicationRecord[] };
  }

  async deleteScheduledPublication(
    guildId: string,
    jobId: string,
  ): Promise<{ ok: boolean; scheduledJobs: ScheduledPublicationRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/embeds/schedule/${encodeURIComponent(jobId)}`,
      {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; scheduledJobs: ScheduledPublicationRecord[] };
  }

  async createManagedWebhook(
    guildId: string,
    input: { channelId: string; name: string; avatarDataUri?: string | null },
  ): Promise<{ webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] }> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/webhooks/managed`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] };
  }

  async verifyExistingWebhook(
    guildId: string,
    input: { webhookUrl: string; label?: string },
  ): Promise<{ webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] }> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/webhooks/verify-existing`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] };
  }

  async updateWebhook(
    guildId: string,
    webhookId: string,
    patch: { name?: string; status?: 'active' | 'disabled'; rotateTokenUrl?: string; avatarDataUri?: string },
  ): Promise<{ webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/webhooks/${encodeURIComponent(webhookId)}`,
      {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: this.jsonHeaders(true),
        body: JSON.stringify(patch),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] };
  }

  async deleteWebhook(
    guildId: string,
    webhookId: string,
  ): Promise<{ ok: boolean; webhooks: GuildWebhookRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/webhooks/${encodeURIComponent(webhookId)}`,
      {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; webhooks: GuildWebhookRecord[] };
  }

  async saveSenderProfile(
    guildId: string,
    input: { id?: string; name: string; avatarUrl?: string | null; defaultWebhookId?: string | null },
  ): Promise<{ profile: SenderProfileRecord; senderProfiles: SenderProfileRecord[] }> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/sender-profiles`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { profile: SenderProfileRecord; senderProfiles: SenderProfileRecord[] };
  }

  async deleteSenderProfile(
    guildId: string,
    profileId: string,
  ): Promise<{ ok: boolean; senderProfiles: SenderProfileRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/sender-profiles/${encodeURIComponent(profileId)}`,
      {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; senderProfiles: SenderProfileRecord[] };
  }

  async uploadGuildMedia(
    guildId: string,
    input: {
      name: string;
      kind: GuildMediaAssetKind;
      sourceType: 'external_url' | 'uploaded' | 'generated_card';
      externalUrl?: string;
      dataUri?: string;
      cardConfig?: Record<string, unknown>;
    },
  ): Promise<{ asset: GuildMediaAsset; mediaAssets: GuildMediaAsset[] }> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/media`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { asset: GuildMediaAsset; mediaAssets: GuildMediaAsset[] };
  }

  async deleteGuildMedia(
    guildId: string,
    assetId: string,
  ): Promise<{ ok: boolean; mediaAssets: GuildMediaAsset[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/media/${encodeURIComponent(assetId)}`,
      {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; mediaAssets: GuildMediaAsset[] };
  }

  // --- Social Alerts ---

  async getSocialWorkspace(guildId: string): Promise<SocialWorkspaceResponse> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/social`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as SocialWorkspaceResponse;
  }

  private networkSocialUrl(guildId: string, ruleId: string) {
    return `/api/guilds/${encodeURIComponent(guildId)}/social/rules/${encodeURIComponent(ruleId)}/network-destinations`;
  }

  async getNetworkSocialDestinations(guildId: string, ruleId: string): Promise<import('../../shared/network-social-alerts').NetworkSocialWorkspace> {
    const response = await fetch(this.networkSocialUrl(guildId, ruleId), { credentials: 'same-origin' });
    if (!response.ok) throw await parseError(response);
    return response.json();
  }

  async getNetworkSocialOptions(guildId: string, ruleId: string, targetId: string): Promise<import('../../shared/network-social-alerts').NetworkSocialOptions> {
    const response = await fetch(this.networkSocialUrl(guildId, ruleId) + '?guildId=' + encodeURIComponent(targetId), { credentials: 'same-origin' });
    if (!response.ok) throw await parseError(response);
    return response.json();
  }

  async saveNetworkSocialDestination(guildId: string, ruleId: string, input: import('../../shared/network-social-alerts').NetworkSocialSave): Promise<import('../../shared/network-social-alerts').NetworkSocialDestination> {
    const response = await fetch(this.networkSocialUrl(guildId, ruleId), { method: 'POST', credentials: 'same-origin', headers: this.jsonHeaders(true), body: JSON.stringify(input) });
    if (!response.ok) throw await parseError(response);
    return response.json();
  }

  async pauseNetworkSocialDestination(guildId: string, ruleId: string, targetId: string): Promise<void> {
    const response = await fetch(this.networkSocialUrl(guildId, ruleId), { method: 'DELETE', credentials: 'same-origin', headers: this.jsonHeaders(true), body: JSON.stringify({ guildId: targetId }) });
    if (!response.ok) throw await parseError(response);
  }

  async createSocialRule(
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
  ): Promise<{ rule: SocialAlertRuleRecord; rules: SocialAlertRuleRecord[] }> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/social/rules`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(true),
      body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { rule: SocialAlertRuleRecord; rules: SocialAlertRuleRecord[] };
  }

  async updateSocialRule(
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
  ): Promise<{ rule: SocialAlertRuleRecord; rules: SocialAlertRuleRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/social/rules/${encodeURIComponent(ruleId)}`,
      {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: this.jsonHeaders(true),
        body: JSON.stringify(patch),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { rule: SocialAlertRuleRecord; rules: SocialAlertRuleRecord[] };
  }

  async deleteSocialRule(
    guildId: string,
    ruleId: string,
  ): Promise<{ ok: boolean; rules: SocialAlertRuleRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/social/rules/${encodeURIComponent(ruleId)}`,
      {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as { ok: boolean; rules: SocialAlertRuleRecord[] };
  }

  async getYouTubeUploads(guildId: string, ruleId: string): Promise<YouTubeUploadList> {
    const resp = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/social/rules/' + encodeURIComponent(ruleId) + '/uploads', { credentials: 'same-origin' });
    if (!resp.ok) throw await parseError(resp);
    return await resp.json() as YouTubeUploadList;
  }

  async getSocialDeliveries(guildId: string, page: number, provider?: SocialProviderId, includeRemoved = false): Promise<SocialDeliveryPage> {
    const query = new URLSearchParams({ page: String(page) });
    if (provider) query.set('provider', provider);
    if (includeRemoved) query.set('includeRemoved', '1');
    const resp = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/social/deliveries?' + query, { credentials: 'same-origin' });
    if (!resp.ok) throw await parseError(resp);
    return await resp.json() as SocialDeliveryPage;
  }

  async removeSocialDeliveryMessages(guildId: string, ids: string[]): Promise<SocialDeliveryRemoveResult> {
    const resp = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/social/deliveries', {
      method: 'POST', credentials: 'same-origin', headers: this.jsonHeaders(true), body: JSON.stringify({ ids }),
    });
    if (!resp.ok) throw await parseError(resp);
    return await resp.json() as SocialDeliveryRemoveResult;
  }

  async getSocialDeliveryMessage(guildId: string, deliveryId: string): Promise<SocialDeliveryMessageDetails> {
    const path = '/api/guilds/' + encodeURIComponent(guildId) + '/social/deliveries/' + encodeURIComponent(deliveryId) + '/message';
    const resp = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
    if (!resp.ok) throw await parseError(resp);
    return await resp.json() as SocialDeliveryMessageDetails;
  }

  async refreshSocialDeliveryMessage(guildId: string, deliveryId: string): Promise<SocialDeliveryRefreshResult> {
    const path = '/api/guilds/' + encodeURIComponent(guildId) + '/social/deliveries/' + encodeURIComponent(deliveryId) + '/message';
    const resp = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: this.jsonHeaders() });
    if (!resp.ok) throw await parseError(resp);
    return await resp.json() as SocialDeliveryRefreshResult;
  }

  async updateSocialDeliveryMessage(guildId: string, deliveryId: string, message: SocialAlertMessage): Promise<SocialDeliveryMessageDetails> {
    const path = '/api/guilds/' + encodeURIComponent(guildId) + '/social/deliveries/' + encodeURIComponent(deliveryId) + '/message';
    const resp = await fetch(path, {
      method: 'PATCH', credentials: 'same-origin', headers: this.jsonHeaders(true), body: JSON.stringify({ message }),
    });
    if (!resp.ok) throw await parseError(resp);
    return await resp.json() as SocialDeliveryMessageDetails;
  }

  async deleteSocialDeliveryMessage(guildId: string, deliveryId: string): Promise<{ ok: boolean; deliveries: SocialAlertDeliveryRecord[] }> {
    const path = '/api/guilds/' + encodeURIComponent(guildId) + '/social/deliveries/' + encodeURIComponent(deliveryId) + '/message';
    const resp = await fetch(path, { method: 'DELETE', credentials: 'same-origin', headers: this.jsonHeaders() });
    if (!resp.ok) throw await parseError(resp);
    return await resp.json() as { ok: boolean; deliveries: SocialAlertDeliveryRecord[] };
  }

  async sendYouTubeUpload(guildId: string, ruleId: string, input: YouTubeUploadSendInput): Promise<YouTubeUploadSendResult> {
    const resp = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/social/rules/' + encodeURIComponent(ruleId) + '/uploads', {
      method: 'POST', credentials: 'same-origin', headers: this.jsonHeaders(true), body: JSON.stringify(input),
    });
    if (!resp.ok) throw await parseError(resp);
    return await resp.json() as YouTubeUploadSendResult;
  }

  async testSocialRule(
    guildId: string,
    ruleId: string,
  ): Promise<{ ok: boolean; rules: SocialAlertRuleRecord[]; deliveries: SocialAlertDeliveryRecord[] }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/social/rules/${encodeURIComponent(ruleId)}/test`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      ok: boolean;
      rules: SocialAlertRuleRecord[];
      deliveries: SocialAlertDeliveryRecord[];
    };
  }

  async checkSocialRuleNow(
    guildId: string,
    ruleId: string,
  ): Promise<{
    ok: boolean;
    message: string;
    rules: SocialAlertRuleRecord[];
    deliveries: SocialAlertDeliveryRecord[];
  }> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/social/rules/${encodeURIComponent(ruleId)}/check`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: this.jsonHeaders(),
      },
    );
    if (!resp.ok) throw await parseError(resp);
    return (await resp.json()) as {
      ok: boolean;
      message: string;
      rules: SocialAlertRuleRecord[];
      deliveries: SocialAlertDeliveryRecord[];
    };
  }

  async signOut(scope?: 'account'): Promise<void> {
    const resp = await fetch(scope === 'account' ? '/api/auth/logout?scope=account' : '/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: this.jsonHeaders(),
    });
    if (!resp.ok) {
      throw await parseError(resp);
    }
    this.csrfToken = null;
  }
}
