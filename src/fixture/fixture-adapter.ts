import type { StudioPublishInput } from '../../shared/types';
import type { SocialAlertMessage, SocialDeliveryMessageDetails, SocialDeliveryPage, SocialDeliveryRefreshResult, SocialDeliveryRemoveResult, YouTubeUploadList, YouTubeUploadSendInput, YouTubeUploadSendResult } from '../../shared/types';
import { readSocialAlertMessage, socialAlertPreviewVars, socialMessagePreset } from '../../shared/social-alert-message';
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
import {
  exportPortableTemplate,
  isValidSafeExternalUrl,
  validateAndRenderEmbedDraft,
} from '../../shared/embed-validation';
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
import {
  collectReferencedMediaIds,
  createStarterPageDocument,
  detectRedirectCycle,
  isReservedSiteSlug,
  normalizePublicSlug,
  validatePageForPublish,
  type PageDocument,
  type SiteDocument,
  type SiteMediaAsset,
  type SitePageRecord,
  type SitePageRevisionRecord,
  type SitePublicProjection,
  type SiteRedirectRecord,
  type SiteReleaseRecord,
} from '../../shared/site-pages';
import { buildStaticSiteArtifacts } from '../../shared/site-static-build';
import { AdapterError, type IntendantAdapter } from '@/lib/data-adapter';
import { createFixtureCommunityStatsClient, createFixtureModerationClient } from './fixture-clients';
import {
  evaluateFixtureMemberAccess,
  FIXTURE_APPEARANCE,
  FIXTURE_DISCORD_AUDIT_LOGS,
  FIXTURE_EMBEDS_WORKSPACES,
  FIXTURE_GUILD_DETAILS,
  FIXTURE_GUILD_ROLES,
  FIXTURE_GUILDS,
  FIXTURE_MEMBERS,
  FIXTURE_NOTIFICATIONS,
  FIXTURE_PERSONAS,
  FIXTURE_SOCIAL_WORKSPACES,
  generateLargeFixtureRoles,
  type FixturePersonaId,
  type FixtureReviewState,
} from './fixture-data';
import {
  buildFixtureAdminServers,
  buildFixtureApplications,
  buildFixtureGrants,
  buildFixtureNotificationConfig,
  buildFixtureSiteWorkspace,
} from './fixture-site-data';

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function emptyDraft(): EmbedMessageDraft {
  return {
    content: '',
    embeds: [],
    linkButtons: [],
    attachments: [],
    componentsV2: [],
  };
}

export class FixturePreviewAdapter implements IntendantAdapter {
  readonly mode = 'fixture' as const;
  readonly signInUrl = null;
  private statsClient = createFixtureCommunityStatsClient();
  private moderationClient = createFixtureModerationClient();
  getStatsClient() { return this.statsClient; }
  getModerationClient() { return this.moderationClient; }
  private personaId: FixturePersonaId;
  private reviewState: FixtureReviewState;
  private detailsByGuild: Record<string, GuildDetail>;
  private notificationsByGuild: Record<string, NotificationsWorkspaceResponse>;
  private appearanceByGuild: Record<string, GuildAppearanceResponse>;
  private embedsByGuild: Record<string, EmbedsWorkspaceResponse>;
  private socialByGuild: Record<string, SocialWorkspaceResponse>;
  private readonly fixtureMessageSnapshots = new Map<string, SocialDeliveryMessageDetails>();
  private siteApplications: SiteAccessApplicationRecord[];
  private siteGrants: SiteAccessGrantRecord[];
  private siteAdminServers: SiteAdminServerRow[];
  private siteNotifState: {
    config: SiteNotificationConfig;
    recentDeliveries: SiteAccessNotificationDeliveryRecord[];
  };
  private siteWorkspace: ReturnType<typeof buildFixtureSiteWorkspace>;
  private publishedPublicPages: SitePublicProjection['pages'];
  private publishedSiteDoc: SiteDocument;
  private siteReleaseArchives = new Map<string, Record<string, unknown>>();

  constructor(
    personaId: FixturePersonaId = 'dual_operator',
    reviewState: FixtureReviewState = 'normal',
  ) {
    this.personaId = personaId;
    this.reviewState = reviewState;
    this.detailsByGuild = deepClone(FIXTURE_GUILD_DETAILS);
    this.notificationsByGuild = deepClone(FIXTURE_NOTIFICATIONS);
    this.appearanceByGuild = deepClone(FIXTURE_APPEARANCE);
    this.embedsByGuild = deepClone(FIXTURE_EMBEDS_WORKSPACES);
    this.socialByGuild = deepClone(FIXTURE_SOCIAL_WORKSPACES);
    this.siteApplications = buildFixtureApplications();
    this.siteGrants = buildFixtureGrants();
    this.siteAdminServers = buildFixtureAdminServers();
    this.siteNotifState = buildFixtureNotificationConfig();
    this.siteWorkspace = buildFixtureSiteWorkspace();
    this.publishedSiteDoc = deepClone(this.siteWorkspace.site);
    this.publishedPublicPages = this.siteWorkspace.pages
      .filter((p) => p.status === 'published')
      .map((p) => ({
        id: p.id,
        slug: p.slug,
        systemKey: p.systemKey,
        doc: deepClone(p.draftDoc),
        updatedAt: p.updatedAt,
      }));
    for (const workspace of Object.values(this.socialByGuild)) {
      for (const delivery of workspace.deliveries) {
        const rule = workspace.rules.find((item) => item.id === delivery.ruleId);
        if (rule && delivery.discordMessageId && (delivery.status === 'sent' || delivery.status === 'edited')) {
          this.saveFixtureMessageSnapshot(delivery, rule);
        }
      }
    }
  }

  buildSignInUrl(): string | null {
    return null;
  }

  private resolveFixtureAccessSnapshot(includePendingCount = false): SiteAccessStatusSnapshot {
    const persona = FIXTURE_PERSONAS[this.personaId];
    const gateEnabled = this.siteWorkspace.readiness.gateEnabled;
    if (this.personaId === 'signed_out') {
      return {
        status: 'signed_out',
        allowed: false,
        isMaster: false,
        gateEnabled,
        canApply: false,
        application: null,
        publicReason: null,
        cooldownUntil: null,
      };
    }
    const isMaster = this.personaId === 'master_admin';
    if (isMaster) {
      const pendingCount = this.siteApplications.filter((a) => a.status === 'pending').length;
      return {
        status: 'approved',
        allowed: true,
        isMaster: true,
        gateEnabled,
        canApply: false,
        application: null,
        publicReason: null,
        cooldownUntil: null,
        ...(includePendingCount ? { pendingCount } : {}),
      };
    }

    const grant = this.siteGrants.find((g) => g.userId === persona.user.id);
    const app = this.siteApplications.find((a) => a.userId === persona.user.id) ?? null;

    if (grant?.status === 'approved' || this.personaId === 'birch_manager') {
      return {
        status: 'approved',
        allowed: true,
        isMaster: false,
        gateEnabled,
        canApply: false,
        application: app
          ? {
              id: app.id,
              userId: app.userId,
              status: app.status,
              revision: app.revision,
              purpose: app.purpose,
              selectedGuildId: app.selectedGuildId,
              selectedGuildName: app.selectedGuildName,
              notes: app.notes,
              publicReason: app.publicReason,
              canReapply: app.canReapply,
              cooldownUntil: app.cooldownUntil,
              submittedAt: app.submittedAt,
              decidedAt: app.decidedAt,
            }
          : null,
        publicReason: null,
        cooldownUntil: null,
      };
    }

    if (grant?.status === 'revoked' || app?.status === 'revoked') {
      return {
        status: 'revoked',
        allowed: !gateEnabled,
        isMaster: false,
        gateEnabled,
        canApply: Boolean(app?.canReapply),
        application: app
          ? {
              id: app.id,
              userId: app.userId,
              status: 'revoked',
              revision: app.revision,
              purpose: app.purpose,
              selectedGuildId: app.selectedGuildId,
              selectedGuildName: app.selectedGuildName,
              notes: app.notes,
              publicReason: app.publicReason ?? grant?.publicReason ?? null,
              canReapply: app.canReapply,
              cooldownUntil: app.cooldownUntil,
              submittedAt: app.submittedAt,
              decidedAt: app.decidedAt,
            }
          : null,
        publicReason: app?.publicReason ?? grant?.publicReason ?? null,
        cooldownUntil: app?.cooldownUntil ?? null,
      };
    }

    if (app) {
      return {
        status: app.status,
        allowed: app.status === 'approved' || !gateEnabled,
        isMaster: false,
        gateEnabled,
        canApply: app.status === 'denied' ? app.canReapply : false,
        application: {
          id: app.id,
          userId: app.userId,
          status: app.status,
          revision: app.revision,
          purpose: app.purpose,
          selectedGuildId: app.selectedGuildId,
          selectedGuildName: app.selectedGuildName,
          notes: app.notes,
          publicReason: app.publicReason,
          canReapply: app.canReapply,
          cooldownUntil: app.cooldownUntil,
          submittedAt: app.submittedAt,
          decidedAt: app.decidedAt,
        },
        publicReason: app.publicReason,
        cooldownUntil: app.cooldownUntil,
      };
    }

    return {
      status: 'unapplied',
      allowed: !gateEnabled,
      isMaster: false,
      gateEnabled,
      canApply: true,
      application: null,
      publicReason: null,
      cooldownUntil: null,
    };
  }

  private assertSiteAccess(): void {
    const snap = this.resolveFixtureAccessSnapshot();
    if (!snap.allowed) {
      throw new AdapterError(
        403,
        'SITE_ACCESS_REQUIRED',
        'Dashboard access requires administrator approval. Apply or check your status at /apply.',
      );
    }
  }

  private assertMasterAdmin(): void {
    if (this.personaId !== 'master_admin') {
      throw new AdapterError(403, 'MASTER_ADMIN_REQUIRED', 'Site administration is restricted to the service administrator.');
    }
  }

  private assertGuildAllowed(guildId: string): void {
    this.assertSiteAccess();
    if (this.reviewState === 'denied') {
      throw new AdapterError(
        403,
        'GUILD_ACCESS_DENIED',
        'Simulated revoked authority: server-side verification denied access for this guild. Private settings and audit records are hidden.',
      );
    }
    const persona = FIXTURE_PERSONAS[this.personaId];
    if (!persona.allowedGuildIds.includes(guildId)) {
      throw new AdapterError(
        403,
        'GUILD_ACCESS_DENIED',
        'This persona does not have authority on the requested fixture server.',
      );
    }
  }

  private syncSharedAssetsAcrossWorkspaces(guildId: string) {
    const app = this.appearanceByGuild[guildId];
    const embeds = this.embedsByGuild[guildId];
    const social = this.socialByGuild[guildId];
    if (embeds && app) {
      app.mediaAssets = deepClone(embeds.mediaAssets);
      app.senderProfiles = deepClone(embeds.senderProfiles);
    }
    if (embeds && social) {
      social.templates = [];
      social.webhooks = deepClone(embeds.webhooks);
      social.senderProfiles = deepClone(embeds.senderProfiles);
    }
  }

  async getSession(options?: { includePendingCount?: boolean }): Promise<SessionResponse> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    if (this.personaId === 'signed_out') {
      return {
        authenticated: false,
        configured: true,
        user: null,
        csrfToken: null,
        access: this.resolveFixtureAccessSnapshot(false),
        turnstileSiteKey: null,
      };
    }
    const persona = FIXTURE_PERSONAS[this.personaId];
    return {
      authenticated: true,
      configured: true,
      user: persona.user,
      csrfToken: null,
      access: this.resolveFixtureAccessSnapshot(Boolean(options?.includePendingCount)),
      turnstileSiteKey: null,
    };
  }

  async getPublicSite(): Promise<SitePublicProjection> {
    return {
      site: deepClone(this.publishedSiteDoc),
      pages: deepClone(this.publishedPublicPages),
      redirects: deepClone(this.siteWorkspace.redirects),
      media: this.siteWorkspace.media.map((m) => ({
        id: m.id,
        filename: m.filename,
        contentType: m.contentType,
        width: m.width,
        height: m.height,
        altDefault: m.altDefault,
        decorative: m.decorative,
        previewUrl: m.previewUrl,
        sha256: m.sha256,
      })),
      liveReleaseTag: this.siteWorkspace.readiness.liveReleaseTag,
      primaryOrigin: this.siteWorkspace.readiness.staticPrimaryOrigin,
      fallbackOrigin: this.siteWorkspace.readiness.staticFallbackOrigin,
    };
  }

  async getAccessStatus(options?: { includeGuilds?: boolean; includeHistory?: boolean }): Promise<{
    access: SiteAccessStatusSnapshot;
    history?: SiteApplicationHistoryEntry[];
    guildOptions?: Array<{ id: string; name: string; authority: string }>;
  }> {
    if (this.personaId === 'signed_out') {
      throw new AdapterError(401, 'UNAUTHENTICATED', 'Sign in with Discord to view your application status.');
    }
    const access = this.resolveFixtureAccessSnapshot(this.personaId === 'master_admin');
    return {
      access,
      ...(options?.includeHistory ? { history: this.siteApplications
        .filter(a => a.userId === FIXTURE_PERSONAS[this.personaId].user.id).slice(0, 20)
        .map(({ id, status, purpose, publicReason, submittedAt, decidedAt }) => ({ id, status, purpose, publicReason, submittedAt, decidedAt })) } : {}),
      ...(options?.includeGuilds
        ? {
            guildOptions: FIXTURE_GUILDS.map((g) => ({
              id: g.id,
              name: g.name,
              authority: g.authorityReason === 'owner' ? 'owner' : 'manage_guild',
            })),
          }
        : {}),
    };
  }

  async submitAccessApplication(input: {
    purpose: string;
    selectedGuildId?: string | null;
    notes?: string | null;
    ownerTest?: boolean;
  }): Promise<{ ok: boolean; deduplicated?: boolean; access: SiteAccessStatusSnapshot }> {
    if (this.personaId === 'signed_out') {
      throw new AdapterError(401, 'UNAUTHENTICATED', 'Sign in before applying.');
    }
    const current = this.resolveFixtureAccessSnapshot();
    if (input.ownerTest) {
      this.assertMasterAdmin();
      if (input.purpose.trim().length < 10 || input.purpose.trim().length > 600) throw new AdapterError(400, 'INVALID_PURPOSE', 'Describe how you plan to use Intendant in 10 to 600 characters.');
      if (input.selectedGuildId && !/^\d{17,20}$/.test(input.selectedGuildId.trim())) throw new AdapterError(400, 'INVALID_GUILD_ID', 'Enter a valid Discord server ID.');
      return { ok: true, access: current };
    }
    if (current.isMaster) throw new AdapterError(400, 'MASTER_BYPASS', 'Use the owner test form.');
    if (current.status === 'pending') {
      return { ok: true, deduplicated: true, access: current };
    }
    const persona = FIXTURE_PERSONAS[this.personaId];
    const nowIso = new Date().toISOString();
    const guild = input.selectedGuildId ? FIXTURE_GUILDS.find((g) => g.id === input.selectedGuildId) : null;
    const record: SiteAccessApplicationRecord = {
      id: `sapp_fix_${Date.now()}`,
      userId: persona.user.id,
      status: 'pending',
      revision: 1,
      username: persona.user.username,
      globalName: persona.user.globalName,
      avatarHash: persona.user.avatarHash,
      purpose: input.purpose.trim(),
      selectedGuildId: guild?.id ?? null,
      selectedGuildName: guild?.name ?? null,
      notes: input.notes?.trim() || null,
      guildSnapshot: FIXTURE_GUILDS.map((g) => ({
        id: g.id,
        name: g.name,
        iconHash: g.iconHash,
        authority: g.authorityReason === 'owner' ? 'owner' : 'manage_guild',
        permissions: '8',
      })),
      guildSnapshotPartial: false,
      guildSnapshotAt: nowIso,
      snapshotRedactedAt: null,
      internalNote: null,
      publicReason: null,
      canReapply: false,
      cooldownUntil: null,
      decidedByUserId: null,
      decidedSource: null,
      decidedAt: null,
      submittedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      delivery: null,
      events: [
        {
          id: `sae_${Date.now()}`,
          applicationId: null,
          targetUserId: persona.user.id,
          actorUserId: persona.user.id,
          actorSource: 'web',
          action: 'application.submitted',
          priorStatus: current.status,
          newStatus: 'pending',
          internalNote: null,
          publicReason: null,
          createdAt: nowIso,
        },
      ],
    };
    this.siteApplications.unshift(record);
    return { ok: true, deduplicated: false, access: this.resolveFixtureAccessSnapshot() };
  }

  async getAdminOverview(): Promise<{
    readiness: SiteAdminCutoverReadiness;
    ownerProfile: SiteOwnerPublicProfile;
    reapplyCooldownHours: number;
  }> {
    this.assertMasterAdmin();
    this.siteWorkspace.readiness.pendingCount = this.siteApplications.filter((a) => a.status === 'pending').length;
    this.siteWorkspace.readiness.approvedUserCount = this.siteGrants.filter((g) => g.status === 'approved').length;
    return {
      readiness: deepClone(this.siteWorkspace.readiness),
      ownerProfile: deepClone(this.siteWorkspace.site.ownerProfile),
      reapplyCooldownHours: 24,
    };
  }

  async updateAdminCutover(gateEnabled: boolean): Promise<{ readiness: SiteAdminCutoverReadiness }> {
    this.assertMasterAdmin();
    this.siteWorkspace.readiness.gateEnabled = gateEnabled;
    if (gateEnabled && !this.siteWorkspace.readiness.cutoverEnabledAt) {
      this.siteWorkspace.readiness.cutoverEnabledAt = new Date().toISOString();
    }
    return { readiness: deepClone(this.siteWorkspace.readiness) };
  }

  async updateAdminOwnerProfile(
    patch: Partial<SiteOwnerPublicProfile> & { syncFromSession?: boolean },
  ): Promise<{ ownerProfile: SiteOwnerPublicProfile }> {
    this.assertMasterAdmin();
    const cur = this.siteWorkspace.site.ownerProfile;
    const next: SiteOwnerPublicProfile = {
      ...cur,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    if (patch.syncFromSession) {
      const owner = FIXTURE_PERSONAS.master_admin.user;
      next.displayName = owner.globalName ?? owner.username;
      next.username = owner.username;
      next.source = 'cached_projection';
    }
    this.siteWorkspace.site.ownerProfile = next;
    this.publishedSiteDoc.ownerProfile = deepClone(next);
    return { ownerProfile: deepClone(next) };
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
    this.assertMasterAdmin();
    const q = (options?.q ?? '').trim().toLowerCase();
    const filtered = q
      ? this.siteAdminServers.filter((s) => s.name.toLowerCase().includes(q) || s.id.includes(q))
      : this.siteAdminServers;
    const page = options?.page ?? 1;
    const pageSize = 25;
    return {
      servers: deepClone(filtered.slice((page - 1) * pageSize, page * pageSize)),
      total: filtered.length,
      page,
      pageSize,
      complete: true,
      rateLimited: false,
      error: null,
    };
  }

  async inspectAdminServer(guildId: string): Promise<{
    server: SiteAdminServerRow;
    summary: string;
    roleHierarchy: { highestBotRoleName: string | null; highestServerRoleName: string | null; rolesAboveBot: number } | null;
    permissions: unknown;
  }> {
    this.assertMasterAdmin();
    const row = this.siteAdminServers.find((s) => s.id === guildId);
    if (!row) throw new AdapterError(404, 'UNKNOWN', 'Server not found in fixture inventory.');
    const live: SiteAdminServerRow = {
      ...row,
      freshness: 'live',
      lastCheckedAt: new Date().toISOString(),
    };
    return {
      server: live,
      summary: live.hasAdministrator
        ? 'Live inspect verified Administrator permission on this fixture server.'
        : 'Live inspect found Administrator missing from Intendant role.',
      roleHierarchy: {
        highestBotRoleName: 'Intendant',
        highestServerRoleName: 'Community Admin',
        rolesAboveBot: live.hasAdministrator ? 1 : 3,
      },
      permissions: [],
    };
  }

  async listAdminApplications(options?: { status?: string; q?: string; page?: number }): Promise<{
    applications: SiteAccessApplicationRecord[];
    counts: Record<string, number>;
    total: number;
    page: number;
    pageSize: number;
  }> {
    this.assertMasterAdmin();
    const counts: Record<string, number> = {
      all: this.siteApplications.length,
      pending: 0,
      approved: 0,
      denied: 0,
      revoked: 0,
    };
    for (const a of this.siteApplications) counts[a.status] = (counts[a.status] ?? 0) + 1;

    const q = (options?.q ?? '').trim().toLowerCase();
    const status = options?.status && options.status !== 'all' ? options.status : null;
    const filtered = this.siteApplications
      .filter((a) => (!status ? true : a.status === status))
      .filter((a) =>
        q
          ? a.username.toLowerCase().includes(q) ||
            (a.globalName ?? '').toLowerCase().includes(q) ||
            a.userId.includes(q)
          : true,
      );
    const page = options?.page ?? 1;
    const pageSize = 20;
    return {
      applications: deepClone(filtered.slice((page - 1) * pageSize, page * pageSize)),
      counts,
      total: filtered.length,
      page,
      pageSize,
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
    this.assertMasterAdmin();
    const idx = this.siteApplications.findIndex((a) => a.id === applicationId);
    if (idx < 0) throw new AdapterError(404, 'UNKNOWN', 'Application not found.');
    const cur = this.siteApplications[idx];
    if (input.expectedRevision !== undefined && input.expectedRevision !== cur.revision) {
      throw new AdapterError(409, 'REVISION_CONFLICT', 'Application was already decided elsewhere.');
    }
    const nextStatus =
      input.decision === 'approve'
        ? 'approved'
        : input.decision === 'deny'
          ? 'denied'
          : input.decision === 'revoke'
            ? 'revoked'
            : cur.status;
    const nowIso = new Date().toISOString();
    const updated: SiteAccessApplicationRecord = {
      ...cur,
      status: nextStatus,
      revision: cur.revision + 1,
      internalNote: input.internalNote !== undefined ? input.internalNote : cur.internalNote,
      publicReason: input.publicReason !== undefined ? input.publicReason : cur.publicReason,
      canReapply: input.decision === 'deny' || input.decision === 'reopen' || (input.decision === 'revoke' && Boolean(input.allowReapply)),
      decidedByUserId: FIXTURE_PERSONAS.master_admin.user.id,
      decidedSource: 'web',
      decidedAt: nextStatus === 'pending' ? null : nowIso,
      updatedAt: nowIso,
      events: [
        {
          id: `sae_${Date.now()}`,
          applicationId: cur.id,
          targetUserId: cur.userId,
          actorUserId: FIXTURE_PERSONAS.master_admin.user.id,
          actorSource: 'web',
          action: `application.${input.decision}`,
          priorStatus: cur.status,
          newStatus: nextStatus,
          internalNote: input.internalNote ?? null,
          publicReason: input.publicReason ?? null,
          createdAt: nowIso,
        },
        ...cur.events,
      ],
    };
    this.siteApplications[idx] = updated;

    const existingGrantIdx = this.siteGrants.findIndex((g) => g.userId === cur.userId);
    if (nextStatus === 'approved') {
      const grant: SiteAccessGrantRecord = {
        userId: cur.userId,
        status: 'approved',
        source: 'application',
        applicationId: cur.id,
        username: cur.username,
        globalName: cur.globalName,
        avatarHash: cur.avatarHash,
        internalNote: updated.internalNote,
        publicReason: null,
        grantedByUserId: FIXTURE_PERSONAS.master_admin.user.id,
        grantedAt: nowIso,
        revokedByUserId: null,
        revokedAt: null,
        updatedAt: nowIso,
      };
      if (existingGrantIdx >= 0) this.siteGrants[existingGrantIdx] = grant;
      else this.siteGrants.unshift(grant);
    } else if (nextStatus === 'revoked' && existingGrantIdx >= 0) {
      this.siteGrants[existingGrantIdx] = {
        ...this.siteGrants[existingGrantIdx],
        status: 'revoked',
        revokedByUserId: FIXTURE_PERSONAS.master_admin.user.id,
        revokedAt: nowIso,
        updatedAt: nowIso,
      };
    }

    return { ok: true, application: deepClone(updated), discordSyncError: null };
  }

  async retryAdminApplicationNotify(applicationId: string): Promise<{
    ok: boolean;
    deliveryStatus: string;
    error: string | null;
    application: SiteAccessApplicationRecord | null;
  }> {
    this.assertMasterAdmin();
    const app = this.siteApplications.find((a) => a.id === applicationId) ?? null;
    return {
      ok: true,
      deliveryStatus: 'sent',
      error: null,
      application: app ? deepClone(app) : null,
    };
  }

  async deleteAdminApplication(applicationId: string, expectedRevision: number): Promise<{ ok: boolean }> {
    this.assertMasterAdmin();
    const app = this.siteApplications.find(item => item.id === applicationId && item.revision === expectedRevision);
    if (!app) throw new AdapterError(409, 'REVISION_CONFLICT', 'The application changed. Refresh and retry.');
    this.siteApplications = this.siteApplications.filter(item => item.id !== app.id);
    return { ok: true };
  }

  async redactAdminApplicationSnapshot(
    applicationId: string,
  ): Promise<{ ok: boolean; application: SiteAccessApplicationRecord | null }> {
    this.assertMasterAdmin();
    const app = this.siteApplications.find((a) => a.id === applicationId);
    if (!app) throw new AdapterError(404, 'UNKNOWN', 'Application not found.');
    app.guildSnapshot = [];
    app.guildSnapshotPartial = false;
    app.snapshotRedactedAt = new Date().toISOString();
    return { ok: true, application: deepClone(app) };
  }

  async listAdminUsers(options?: { status?: string; q?: string }): Promise<{ users: SiteAccessGrantRecord[] }> {
    this.assertMasterAdmin();
    const q = (options?.q ?? '').trim().toLowerCase();
    const status = options?.status && options.status !== 'all' ? options.status : null;
    const filtered = this.siteGrants
      .filter((u) => (!status ? true : u.status === status))
      .filter((u) =>
        q
          ? u.userId.includes(q) ||
            (u.username ?? '').toLowerCase().includes(q) ||
            (u.globalName ?? '').toLowerCase().includes(q)
          : true,
      );
    return { users: deepClone(filtered) };
  }

  async allowlistAdminUser(input: {
    userId: string;
    internalNote?: string | null;
  }): Promise<{ ok: boolean; discordReadbackVerified: boolean; user: SiteAccessGrantRecord }> {
    this.assertMasterAdmin();
    const uid = input.userId.trim();
    if (!/^\d{17,20}$/.test(uid)) {
      throw new AdapterError(400, 'UNKNOWN', 'Enter a valid 17-20 digit Discord user ID.');
    }
    const nowIso = new Date().toISOString();
    const grant: SiteAccessGrantRecord = {
      userId: uid,
      status: 'approved',
      source: 'manual_id',
      applicationId: null,
      username: `user_${uid.slice(-4)}`,
      globalName: `Allowlisted ${uid.slice(-4)}`,
      avatarHash: null,
      internalNote: input.internalNote?.trim() || null,
      publicReason: null,
      grantedByUserId: FIXTURE_PERSONAS.master_admin.user.id,
      grantedAt: nowIso,
      revokedByUserId: null,
      revokedAt: null,
      updatedAt: nowIso,
    };
    const idx = this.siteGrants.findIndex((g) => g.userId === uid);
    if (idx >= 0) this.siteGrants[idx] = grant;
    else this.siteGrants.unshift(grant);
    return { ok: true, discordReadbackVerified: true, user: deepClone(grant) };
  }

  async revokeAdminUser(
    userId: string,
    input?: { internalNote?: string | null; publicReason?: string | null },
  ): Promise<{ ok: boolean; user: SiteAccessGrantRecord; discordSyncError: string | null }> {
    this.assertMasterAdmin();
    const idx = this.siteGrants.findIndex((g) => g.userId === userId);
    if (idx < 0) throw new AdapterError(404, 'UNKNOWN', 'Grant not found.');
    const nowIso = new Date().toISOString();
    this.siteGrants[idx] = {
      ...this.siteGrants[idx],
      status: 'revoked',
      internalNote: input?.internalNote ?? this.siteGrants[idx].internalNote,
      publicReason: input?.publicReason ?? null,
      revokedByUserId: FIXTURE_PERSONAS.master_admin.user.id,
      revokedAt: nowIso,
      updatedAt: nowIso,
    };
    return { ok: true, user: deepClone(this.siteGrants[idx]), discordSyncError: null };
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
    this.assertMasterAdmin();
    if (guildId === '200000000000000002') {
      return {
        channels: [
          { id: '200000000000000901', name: 'workshop-ops', type: 0, parentId: null, privacyStatus: 'private' },
          { id: '200000000000000902', name: 'public-lobby', type: 0, parentId: null, privacyStatus: 'public_warning' },
        ],
      };
    }
    return {
      channels: [
        { id: '100000000000000902', name: 'owner-access-review', type: 0, parentId: null, privacyStatus: 'private' },
        { id: '100000000000000901', name: 'general', type: 0, parentId: null, privacyStatus: 'public_warning' },
      ],
    };
  }

  async getAdminNotifications(): Promise<{
    config: SiteNotificationConfig;
    recentDeliveries: SiteAccessNotificationDeliveryRecord[];
  }> {
    this.assertMasterAdmin();
    return deepClone(this.siteNotifState);
  }

  async updateAdminNotifications(input: {
    guildId: string;
    guildName?: string | null;
    channelId: string;
    channelName?: string | null;
    privacyAcknowledged?: boolean;
    template?: SiteReviewCardTemplate;
  }): Promise<{ ok: boolean; config: SiteNotificationConfig }> {
    this.assertMasterAdmin();
    const channels = await this.getAdminNotificationChannels(input.guildId);
    const matched = channels.channels.find((c) => c.id === input.channelId);
    const isPrivate = matched ? matched.privacyStatus === 'private' : false;
    if (!isPrivate && !input.privacyAcknowledged) {
      throw new AdapterError(
        409,
        'UNKNOWN',
        'This channel appears visible to @everyone. Choose a private channel or confirm privacy acknowledgement.',
      );
    }
    this.siteNotifState.config = {
      guildId: input.guildId,
      guildName: input.guildName ?? this.siteAdminServers.find((s) => s.id === input.guildId)?.name ?? input.guildId,
      channelId: input.channelId,
      channelName: input.channelName ?? matched?.name ?? input.channelId,
      privacyVerified: isPrivate,
      privacyAcknowledged: Boolean(input.privacyAcknowledged),
      privacyNote: isPrivate ? '@everyone is denied View Channel on this destination.' : 'Owner confirmed channel privacy.',
      template: input.template ?? this.siteNotifState.config.template,
      updatedAt: new Date().toISOString(),
    };
    return { ok: true, config: deepClone(this.siteNotifState.config) };
  }

  async sendAdminTestNotification(): Promise<{
    ok: boolean;
    messageId: string | null;
    messageUrl: string | null;
  }> {
    this.assertMasterAdmin();
    const nowIso = new Date().toISOString();
    const msgId = `88890000000${Date.now() % 10000}`;
    const msgUrl = `https://discord.com/channels/${this.siteNotifState.config.guildId}/${this.siteNotifState.config.channelId}/${msgId}`;
    this.siteNotifState.recentDeliveries.unshift({
      id: `sand_test_${Date.now()}`,
      applicationId: 'synthetic_test',
      guildId: this.siteNotifState.config.guildId ?? '100000000000000001',
      channelId: this.siteNotifState.config.channelId ?? '100000000000000902',
      discordMessageId: msgId,
      discordMessageUrl: msgUrl,
      isSyntheticTest: true,
      status: 'sent',
      syncedStatus: 'pending',
      errorMessage: null,
      attemptCount: 1,
      lastAttemptAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return { ok: true, messageId: msgId, messageUrl: msgUrl };
  }

  async getAdminPagesWorkspace(): Promise<{
    site: SiteDocument;
    siteDraftRevision: number;
    liveReleaseId: string | null;
    pages: SitePageRecord[];
    redirects: SiteRedirectRecord[];
    media: SiteMediaAsset[];
    releases: SiteReleaseRecord[];
  }> {
    this.assertMasterAdmin();
    return {
      site: deepClone(this.siteWorkspace.site),
      siteDraftRevision: this.siteWorkspace.siteDraftRevision,
      liveReleaseId: this.siteWorkspace.liveReleaseId,
      pages: deepClone(this.siteWorkspace.pages),
      redirects: deepClone(this.siteWorkspace.redirects),
      media: deepClone(this.siteWorkspace.media),
      releases: deepClone(this.siteWorkspace.releases),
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
    this.assertMasterAdmin();
    const norm = normalizePublicSlug(input.slug);
    if (!norm || isReservedSiteSlug(norm)) {
      throw new AdapterError(400, 'UNKNOWN', 'Invalid or reserved page route.');
    }
    if (this.siteWorkspace.pages.some((p) => p.slug === norm)) {
      throw new AdapterError(400, 'UNKNOWN', `A page already exists at "${norm}".`);
    }
    const starter = createStarterPageDocument(input.template ?? 'blank', norm);
    const title = input.title?.trim() || starter.title;
    const navLabel = input.navLabel?.trim() || title;
    const doc: PageDocument = { ...starter, title, navLabel, canonicalPath: norm };
    const id = `pg_${Date.now()}`;
    const nowIso = new Date().toISOString();
    const page: SitePageRecord = {
      id,
      slug: norm,
      title,
      status: 'draft',
      isSystem: false,
      systemKey: null,
      draftDoc: doc,
      draftRevision: 1,
      publishedRevisionId: null,
      publishedRevisionNumber: null,
      hasPendingChanges: true,
      lastEditorUserId: FIXTURE_PERSONAS.master_admin.user.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const rev: SitePageRevisionRecord = {
      id: `rev_${id}_1`,
      pageId: id,
      revisionNumber: 1,
      doc: deepClone(doc),
      summary: 'Created page',
      createdByUserId: FIXTURE_PERSONAS.master_admin.user.id,
      createdAt: nowIso,
    };
    this.siteWorkspace.pages.push(page);
    this.siteWorkspace.revisionsByPage[id] = [rev];
    return {
      page: deepClone(page),
      revisions: [deepClone(rev)],
      pages: deepClone(this.siteWorkspace.pages),
    };
  }

  async getAdminPageDetail(pageId: string): Promise<{
    page: SitePageRecord;
    revisions: SitePageRevisionRecord[];
  }> {
    this.assertMasterAdmin();
    const page = this.siteWorkspace.pages.find((p) => p.id === pageId);
    if (!page) throw new AdapterError(404, 'UNKNOWN', 'Page not found.');
    return {
      page: deepClone(page),
      revisions: deepClone(this.siteWorkspace.revisionsByPage[pageId] ?? []),
    };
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
    this.assertMasterAdmin();
    const idx = this.siteWorkspace.pages.findIndex((p) => p.id === pageId);
    if (idx < 0) throw new AdapterError(404, 'UNKNOWN', 'Page not found.');
    const cur = this.siteWorkspace.pages[idx];
    const nowIso = new Date().toISOString();

    if (payload.action === 'duplicate') {
      const targetSlug = normalizePublicSlug(
        typeof payload.slug === 'string' ? payload.slug : `${cur.slug === '/' ? '/home' : cur.slug}-copy`,
      );
      if (!targetSlug || isReservedSiteSlug(targetSlug) || this.siteWorkspace.pages.some((p) => p.slug === targetSlug)) {
        throw new AdapterError(400, 'UNKNOWN', 'Choose an unused non-reserved slug for the copy.');
      }
      return this.createAdminPage({ slug: targetSlug, title: `${cur.title} (Copy)`, template: 'blank' });
    }

    if (payload.action === 'restore_revision' && typeof payload.revisionId === 'string') {
      const revs = this.siteWorkspace.revisionsByPage[pageId] ?? [];
      const found = revs.find((r) => r.id === payload.revisionId);
      if (!found) throw new AdapterError(404, 'UNKNOWN', 'Revision not found.');
      cur.draftDoc = deepClone(found.doc);
      cur.draftRevision += 1;
      cur.title = found.doc.title;
      cur.hasPendingChanges = true;
      cur.updatedAt = nowIso;
      revs.unshift({
        id: `rev_${pageId}_${cur.draftRevision}`,
        pageId,
        revisionNumber: cur.draftRevision,
        doc: deepClone(cur.draftDoc),
        summary: `Restored revision #${found.revisionNumber}`,
        createdByUserId: FIXTURE_PERSONAS.master_admin.user.id,
        createdAt: nowIso,
      });
      return {
        page: deepClone(cur),
        revisions: deepClone(revs),
        pages: deepClone(this.siteWorkspace.pages),
      };
    }

    if (payload.action === 'unpublish' || payload.action === 'archive' || payload.action === 'restore_draft') {
      if (cur.isSystem && payload.action !== 'restore_draft') {
        throw new AdapterError(400, 'UNKNOWN', 'System pages cannot be unpublished or archived.');
      }
      cur.status = payload.action === 'archive' ? 'archived' : payload.action === 'unpublish' ? 'unpublished' : 'draft';
      cur.updatedAt = nowIso;
      this.publishedPublicPages = this.publishedPublicPages.filter((p) => p.id !== cur.id || cur.status === 'published');
      return {
        page: deepClone(cur),
        revisions: deepClone(this.siteWorkspace.revisionsByPage[pageId] ?? []),
        pages: deepClone(this.siteWorkspace.pages),
      };
    }

    if (typeof payload.newSlug === 'string' && payload.newSlug.trim()) {
      const nextSlug = normalizePublicSlug(payload.newSlug);
      if (!nextSlug || isReservedSiteSlug(nextSlug) || cur.isSystem) {
        throw new AdapterError(400, 'UNKNOWN', 'Cannot rename to that slug.');
      }
      const oldSlug = cur.slug;
      cur.slug = nextSlug;
      cur.draftDoc.canonicalPath = nextSlug;
      cur.draftRevision += 1;
      cur.hasPendingChanges = true;
      cur.updatedAt = nowIso;
      if (payload.createRedirect === true && oldSlug !== nextSlug) {
        this.siteWorkspace.redirects.push({
          fromPath: oldSlug,
          toPath: nextSlug,
          statusCode: 301,
          createdByUserId: FIXTURE_PERSONAS.master_admin.user.id,
          createdAt: nowIso,
        });
      }
      return {
        page: deepClone(cur),
        revisions: deepClone(this.siteWorkspace.revisionsByPage[pageId] ?? []),
        pages: deepClone(this.siteWorkspace.pages),
        redirects: deepClone(this.siteWorkspace.redirects),
      };
    }

    if (typeof payload.expectedDraftRevision === 'number' && payload.expectedDraftRevision !== cur.draftRevision) {
      throw new AdapterError(
        409,
        'REVISION_CONFLICT',
        `Page was modified elsewhere (yours #${payload.expectedDraftRevision}, current #${cur.draftRevision}).`,
      );
    }

    const doc = payload.doc as PageDocument;
    cur.draftDoc = deepClone(doc);
    cur.title = doc.title;
    cur.draftRevision += 1;
    cur.hasPendingChanges = true;
    cur.updatedAt = nowIso;
    const revs = (this.siteWorkspace.revisionsByPage[pageId] ??= []);
    if (payload.recordRevision === true || cur.draftRevision % 3 === 0) {
      revs.unshift({
        id: `rev_${pageId}_${cur.draftRevision}`,
        pageId,
        revisionNumber: cur.draftRevision,
        doc: deepClone(doc),
        summary: typeof payload.summary === 'string' ? payload.summary : 'Saved draft checkpoint',
        createdByUserId: FIXTURE_PERSONAS.master_admin.user.id,
        createdAt: nowIso,
      });
    }
    return {
      page: deepClone(cur),
      revisions: deepClone(revs),
      pages: deepClone(this.siteWorkspace.pages),
    };
  }

  async deleteAdminPage(pageId: string): Promise<{ ok: boolean; pages: SitePageRecord[] }> {
    this.assertMasterAdmin();
    const cur = this.siteWorkspace.pages.find((p) => p.id === pageId);
    if (!cur) throw new AdapterError(404, 'UNKNOWN', 'Page not found.');
    if (cur.isSystem || cur.status === 'published') {
      throw new AdapterError(409, 'UNKNOWN', 'Unpublish non-system pages before deleting.');
    }
    this.siteWorkspace.pages = this.siteWorkspace.pages.filter((p) => p.id !== pageId);
    return { ok: true, pages: deepClone(this.siteWorkspace.pages) };
  }

  async updateAdminSiteLayout(patch: {
    theme?: Partial<SiteDocument['theme']>;
    layout?: Partial<SiteDocument['layout']>;
    sharedSections?: SiteDocument['sharedSections'];
  }): Promise<{ site: SiteDocument; siteDraftRevision: number }> {
    this.assertMasterAdmin();
    this.siteWorkspace.site = {
      ...this.siteWorkspace.site,
      theme: patch.theme ? { ...this.siteWorkspace.site.theme, ...patch.theme } : this.siteWorkspace.site.theme,
      layout: patch.layout ? { ...this.siteWorkspace.site.layout, ...patch.layout } : this.siteWorkspace.site.layout,
      sharedSections: patch.sharedSections ?? this.siteWorkspace.site.sharedSections,
    };
    this.siteWorkspace.siteDraftRevision += 1;
    return {
      site: deepClone(this.siteWorkspace.site),
      siteDraftRevision: this.siteWorkspace.siteDraftRevision,
    };
  }

  async upsertAdminRedirect(input: {
    fromPath: string;
    toPath: string;
    statusCode?: 301 | 302;
  }): Promise<{ redirects: SiteRedirectRecord[] }> {
    this.assertMasterAdmin();
    const fromNorm = normalizePublicSlug(input.fromPath);
    const toNorm = normalizePublicSlug(input.toPath);
    if (!fromNorm || !toNorm || isReservedSiteSlug(fromNorm) || isReservedSiteSlug(toNorm) || fromNorm === toNorm) {
      throw new AdapterError(400, 'UNKNOWN', 'Invalid redirect source or destination.');
    }
    const nextList = [
      ...this.siteWorkspace.redirects.filter((r) => r.fromPath !== fromNorm),
      {
        fromPath: fromNorm,
        toPath: toNorm,
        statusCode: input.statusCode ?? 301,
        createdByUserId: FIXTURE_PERSONAS.master_admin.user.id,
        createdAt: new Date().toISOString(),
      },
    ];
    if (detectRedirectCycle(nextList)) {
      throw new AdapterError(400, 'UNKNOWN', 'Redirect loop detected.');
    }
    this.siteWorkspace.redirects = nextList;
    return { redirects: deepClone(this.siteWorkspace.redirects) };
  }

  async deleteAdminRedirect(fromPath: string): Promise<{ redirects: SiteRedirectRecord[] }> {
    this.assertMasterAdmin();
    this.siteWorkspace.redirects = this.siteWorkspace.redirects.filter((r) => r.fromPath !== fromPath);
    return { redirects: deepClone(this.siteWorkspace.redirects) };
  }

  async uploadAdminSiteMedia(input: {
    name: string;
    filename: string;
    dataUri: string;
    altDefault?: string;
    decorative?: boolean;
  }): Promise<{ asset: SiteMediaAsset; media: SiteMediaAsset[] }> {
    this.assertMasterAdmin();
    if (!input.dataUri.startsWith('data:image/') || input.dataUri.startsWith('data:image/svg')) {
      throw new AdapterError(400, 'UNKNOWN', 'Only raster PNG, JPEG, GIF, and WEBP uploads are allowed.');
    }
    const contentType = input.dataUri.startsWith('data:image/jpeg')
      ? 'image/jpeg'
      : input.dataUri.startsWith('data:image/webp')
        ? 'image/webp'
        : input.dataUri.startsWith('data:image/gif')
          ? 'image/gif'
          : 'image/png';
    const asset: SiteMediaAsset = {
      id: `smed_${Date.now()}`,
      name: input.name || input.filename,
      filename: input.filename,
      contentType,
      byteSize: Math.round((input.dataUri.length * 3) / 4),
      width: 1200,
      height: 675,
      sha256: `fixture_${Date.now()}`,
      altDefault: input.altDefault ?? '',
      decorative: Boolean(input.decorative),
      previewUrl: input.dataUri,
      createdAt: new Date().toISOString(),
    };
    this.siteWorkspace.media.unshift(asset);
    return { asset: deepClone(asset), media: deepClone(this.siteWorkspace.media) };
  }

  async deleteAdminSiteMedia(mediaId: string): Promise<{ ok: boolean; media: SiteMediaAsset[] }> {
    this.assertMasterAdmin();
    const refs = collectReferencedMediaIds(
      this.siteWorkspace.site,
      this.siteWorkspace.pages.map((p) => ({ doc: p.draftDoc })),
    );
    if (refs.has(mediaId)) {
      throw new AdapterError(409, 'UNKNOWN', 'Image is still referenced on a page. Remove references before deleting.');
    }
    this.siteWorkspace.media = this.siteWorkspace.media.filter((m) => m.id !== mediaId);
    return { ok: true, media: deepClone(this.siteWorkspace.media) };
  }

  async publishAdminRelease(input?: {
    pageIds?: string[];
    expectedParentReleaseId?: string | null;
  }): Promise<{
    ok: boolean;
    deduplicated?: boolean;
    release: SiteReleaseRecord;
    releases: SiteReleaseRecord[];
    pages: SitePageRecord[];
  }> {
    this.assertMasterAdmin();
    if (
      input?.expectedParentReleaseId !== undefined &&
      input.expectedParentReleaseId !== this.siteWorkspace.liveReleaseId
    ) {
      throw new AdapterError(409, 'REVISION_CONFLICT', 'A newer site release was published elsewhere.');
    }

    const mediaIds = new Set(this.siteWorkspace.media.map((m) => m.id));
    const knownSlugs = new Set(this.siteWorkspace.pages.map((p) => p.slug));
    for (const p of this.siteWorkspace.pages) {
      if (p.status === 'archived') continue;
      const issues = validatePageForPublish({
        page: { slug: p.slug, systemKey: p.systemKey, doc: p.draftDoc },
        site: this.siteWorkspace.site,
        mediaIds,
        knownPublishedSlugs: knownSlugs,
      }).filter((i) => i.severity === 'error');
      if (issues.length > 0) {
        throw new AdapterError(400, 'UNKNOWN', `Publish blocked on ${p.slug}: ${issues[0].message}`);
      }
    }

    const nowIso = new Date().toISOString();
    const relTag = `rel_fix_${Date.now()}`;
    const targetIds = new Set(input?.pageIds ?? []);
    const pubPages = this.siteWorkspace.pages.filter(p => p.status !== 'archived' && p.status !== 'unpublished').map(p => {
      const old = this.publishedPublicPages.find(previous => previous.id === p.id);
      return targetIds.size && !targetIds.has(p.id) && old ? { ...p, draftDoc: old.doc } : p;
    });
    const artifacts = await buildStaticSiteArtifacts({
      revisionTag: relTag,
      site: this.siteWorkspace.site,
      pages: pubPages.map((p) => ({
        id: p.id,
        slug: p.slug,
        status: p.status,
        draftRevision: p.draftRevision,
        publishedRevisionNumber: p.publishedRevisionNumber,
        systemKey: p.systemKey,
        doc: p.draftDoc,
      })),
      redirects: this.siteWorkspace.redirects,
      media: this.siteWorkspace.media.map((asset) => ({
        asset,
        bytes: Uint8Array.from(atob(asset.previewUrl.split(',')[1] ?? ''), (c) => c.charCodeAt(0)),
      })),
      createdAt: nowIso,
    });

    const release: SiteReleaseRecord = {
      id: `srel_${Date.now()}`,
      revisionTag: relTag,
      status: 'prepared',
      parentReleaseId: this.siteWorkspace.liveReleaseId,
      manifest: artifacts.manifest,
      targetReceipts: [
        {
          target: 'local_bundle',
          status: 'prepared',
          url: null,
          deploymentId: relTag,
          verifiedAt: null,
          errorMessage: null,
        },
        {
          target: 'cloudflare_pages',
          status: 'not_configured',
          url: null,
          deploymentId: null,
          verifiedAt: null,
          errorMessage: 'Cloudflare Pages Direct Upload is disabled in fixture preview.',
        },
      ],
      errorMessage: null,
      createdByUserId: FIXTURE_PERSONAS.master_admin.user.id,
      createdAt: nowIso,
      publishedAt: null,
    };

    this.siteWorkspace.releases.unshift(release);
    this.siteReleaseArchives.set(release.id, JSON.parse(artifacts.bundleJson) as Record<string, unknown>);

    return {
      ok: true,
      release: deepClone(release),
      releases: deepClone(this.siteWorkspace.releases),
      pages: deepClone(this.siteWorkspace.pages),
    };
  }

  async activateAdminRelease(releaseId: string): Promise<{ ok: boolean; release: SiteReleaseRecord; releases: SiteReleaseRecord[] }> {
    this.assertMasterAdmin();
    const release = this.siteWorkspace.releases.find(r => r.id === releaseId);
    const archive = this.siteReleaseArchives.get(releaseId);
    if (!release || !archive) throw new AdapterError(404, 'UNKNOWN', 'Fixture release not found.');
    if (release.parentReleaseId !== this.siteWorkspace.liveReleaseId) throw new AdapterError(409, 'REVISION_CONFLICT', 'Fixture live parent changed.');
    release.status = 'live'; release.publishedAt = new Date().toISOString();
    this.siteWorkspace.liveReleaseId = release.id;
    this.publishedSiteDoc = deepClone(archive.site as SiteDocument);
    this.publishedPublicPages = (archive.pages as Array<{ id: string; slug: string; systemKey: SitePageRecord['systemKey']; doc: PageDocument }>).map(p => ({ ...p, updatedAt: release.publishedAt! }));
    return { ok: true, release: deepClone(release), releases: deepClone(this.siteWorkspace.releases) };
  }

  async rollbackAdminRelease(releaseId: string): Promise<{ ok: boolean; release: SiteReleaseRecord; releases: SiteReleaseRecord[]; pages: SitePageRecord[] }> {
    this.assertMasterAdmin();
    const target = this.siteWorkspace.releases.find(r => r.id === releaseId);
    const archive = this.siteReleaseArchives.get(releaseId);
    if (!target?.publishedAt || !archive) throw new AdapterError(404, 'UNKNOWN', 'A previously activated fixture archive is required.');
    const id = crypto.randomUUID();
    const release: SiteReleaseRecord = { ...deepClone(target), id, revisionTag: 'rollback-' + id,
      status: 'prepared', parentReleaseId: this.siteWorkspace.liveReleaseId, publishedAt: null, targetReceipts: [], createdAt: new Date().toISOString() };
    this.siteWorkspace.releases.unshift(release);
    this.siteReleaseArchives.set(id, deepClone(archive));
    return { ok: true, release: deepClone(release), releases: deepClone(this.siteWorkspace.releases), pages: deepClone(this.siteWorkspace.pages) };
  }

  async exportAdminSiteArchive(releaseId?: string): Promise<Record<string, unknown>> {
    this.assertMasterAdmin();
    if (releaseId) {
      const archive = this.siteReleaseArchives.get(releaseId);
      if (!archive) throw new AdapterError(404, 'UNKNOWN', 'Fixture archive not found.');
      return deepClone(archive);
    }
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      site: deepClone(this.siteWorkspace.site),
      pages: this.siteWorkspace.pages.map((p) => ({
        id: p.id,
        slug: p.slug,
        status: p.status,
        systemKey: p.systemKey,
        doc: deepClone(p.draftDoc),
      })),
      redirects: deepClone(this.siteWorkspace.redirects),
      media: deepClone(this.siteWorkspace.media),
    };
  }

  async importAdminSiteArchive(archive: Record<string, unknown>): Promise<{
    ok: boolean;
    pages: SitePageRecord[];
    site: SiteDocument;
  }> {
    this.assertMasterAdmin();
    if (archive.site && typeof archive.site === 'object') {
      this.siteWorkspace.site = deepClone(archive.site as SiteDocument);
    }
    return {
      ok: true,
      pages: deepClone(this.siteWorkspace.pages),
      site: deepClone(this.siteWorkspace.site),
    };
  }

  async getInstallUrls(guildId?: string): Promise<InstallUrlsResponse> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    if (guildId) {
      this.assertGuildAllowed(guildId);
    }
    return {
      configured: false,
      canGenerateInvite: false,
      guildId: guildId ?? null,
      integrationType: 0,
      scopes: ['bot', 'applications.commands'],
      adminUrl: null,
      adminPermissionsBitfield: '8',
      note: 'Live Discord invite links require DISCORD_CLIENT_ID on the Worker and are disabled in fixture preview.',
    };
  }

  async listGuilds(): Promise<GuildSummary[]> {
    this.assertSiteAccess();
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    if (this.reviewState === 'empty') {
      return [];
    }
    const persona = FIXTURE_PERSONAS[this.personaId];
    return FIXTURE_GUILDS.filter((g) => persona.allowedGuildIds.includes(g.id)).map(
      (g) =>
        this.reviewState === 'not_installed'
          ? {
              ...g,
              installationStatus: 'not_installed',
              diagnosticStatus: 'not_installed',
            }
          : g,
    );
  }

  async getGuildDetail(guildId: string): Promise<GuildDetail> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    if (this.reviewState === 'unavailable') {
      throw new AdapterError(
        503,
        'DISCORD_API_UNAVAILABLE',
        'Simulated Discord REST outage or rate limit: Intendant cannot verify current server authority and fails closed.',
      );
    }
    this.assertGuildAllowed(guildId);

    const detail = this.detailsByGuild[guildId];
    if (!detail) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }

    const notifWorkspace = this.notificationsByGuild[guildId];
    const unreadNotificationCount = notifWorkspace
      ? notifWorkspace.unreadCount
      : (detail.unreadNotificationCount ?? 0);

    if (this.reviewState === 'not_installed') {
      return {
        ...detail,
        unreadNotificationCount,
        guild: {
          ...detail.guild,
          installationStatus: 'not_installed',
          diagnosticStatus: 'not_installed',
        },
        botAccess: {
          installationStatus: 'not_installed',
          hasAdministratorGrant: null,
          checkedAt: detail.botAccess.checkedAt,
          lastSuccessfulCheckAt: detail.botAccess.lastSuccessfulCheckAt,
          summary: 'Simulated state: Intendant is not installed on this server yet.',
          permissions: [],
          channelScopeNote:
            'Bot is not present in this server, so permissions and roles cannot be inspected.',
        },
        installSupport: {
          canGenerateInvite: false,
          inviteUrl: null,
          adminInviteUrl: null,
          integrationType: 0,
          scopes: ['bot', 'applications.commands'],
          requestedPermissionsBitfield: '8',
          requestedPermissionLabels: ['Administrator'],
          note: 'In production, Setup generates server-specific Discord invites here. Opening an invite does not confirm installation until rechecked.',
        },
        attention: [
          {
            id: 'fixture-bot-not-installed',
            severity: 'error',
            title: 'Intendant is not installed on this server',
            affectedTarget: 'Server installation (simulated)',
            checkedAt: detail.botAccess.checkedAt,
            reason: 'Simulated check returned bot absent from this server.',
            nextStep: 'Open Setup to invite Intendant with Administrator, then recheck installation.',
          },
        ],
      };
    }

    return { ...detail, unreadNotificationCount };
  }

  async getGuildRoles(guildId: string): Promise<GuildRolesResponse> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    if (this.reviewState === 'unavailable') {
      const detail = this.detailsByGuild[guildId] ?? this.detailsByGuild['100000000000000001'];
      return {
        guild: {
          id: detail.guild.id,
          name: detail.guild.name,
          iconHash: null,
        },
        checkedAt: '2026-12-04T19:45:00Z (simulated)',
        lastSuccessfulCheckAt: detail.botAccess.lastSuccessfulCheckAt,
        userAuthority: detail.userAuthority,
        installationStatus: 'unavailable',
        rateLimited: true,
        retryAfterSeconds: 12,
        statusMessage:
          'Simulated Discord rate limit (429, retry in ~12s). Previous successful check timestamp preserved.',
        botRoleContext: {
          botHasAdministrator: null,
          botHasManageRoles: null,
          botHasViewChannel: null,
          botHighestRoleId: null,
          botHighestRoleName: null,
          botHighestRolePosition: null,
          botRoleIds: [],
        },
        channelCoverage: {
          status: 'unknown',
          checkedVisibleChannels: 0,
          summary: 'Channel overwrites could not be checked during simulated rate limit.',
          unverifiedScopes: ['Rate limit prevented reading Discord channels.'],
        },
        roles: [],
      };
    }

    this.assertGuildAllowed(guildId);
    const detail = this.detailsByGuild[guildId];
    if (!detail) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }

    if (this.reviewState === 'not_installed') {
      return {
        guild: {
          id: detail.guild.id,
          name: detail.guild.name,
          iconHash: null,
        },
        checkedAt: detail.botAccess.checkedAt,
        lastSuccessfulCheckAt: detail.botAccess.lastSuccessfulCheckAt,
        userAuthority: detail.userAuthority,
        installationStatus: 'not_installed',
        rateLimited: false,
        retryAfterSeconds: null,
        statusMessage:
          'Intendant is not installed on this server yet, so Discord roles cannot be read.',
        botRoleContext: {
          botHasAdministrator: null,
          botHasManageRoles: null,
          botHasViewChannel: null,
          botHighestRoleId: null,
          botHighestRoleName: null,
          botHighestRolePosition: null,
          botRoleIds: [],
        },
        channelCoverage: {
          status: 'unavailable',
          checkedVisibleChannels: 0,
          summary: 'Bot is not installed; server roles and channel access cannot be checked.',
          unverifiedScopes: ['Bot not installed on this server.'],
        },
        roles: [],
      };
    }

    if (this.reviewState === 'large_roles') {
      return generateLargeFixtureRoles(detail.guild.id, detail.guild.name);
    }

    const roles = FIXTURE_GUILD_ROLES[guildId];
    if (!roles) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }
    return roles;
  }

  async refreshDiagnostics(guildId: string): Promise<GuildDetail> {
    return this.getGuildDetail(guildId);
  }

  async setDiagnosticsEnabled(guildId: string): Promise<GuildDetail> {
    return this.getGuildDetail(guildId);
  }

  async acknowledgeIssue(
    guildId: string,
    issueId: string,
  ): Promise<{ issue: GuildIssue; issues: GuildIssue[]; auditEvents: AuditRecord[] }> {
    this.assertGuildAllowed(guildId);
    const detail = this.detailsByGuild[guildId];
    if (!detail || !detail.issues) {
      throw new AdapterError(404, 'ISSUE_NOT_FOUND', 'Issue not found.');
    }
    const target = detail.issues.find((i) => i.id === issueId);
    if (!target) {
      throw new AdapterError(404, 'ISSUE_NOT_FOUND', 'Issue not found for this server.');
    }
    const nowIso = new Date().toISOString();
    const persona = FIXTURE_PERSONAS[this.personaId];
    const auditId = `fixture-ack-${Date.now()}`;
    target.status = 'acknowledged';
    target.acknowledgedAt = nowIso;
    target.acknowledgedByUserId = persona.user.id;
    target.lastAuditEventId = auditId;

    detail.auditEvents.unshift({
      id: auditId,
      guildId,
      interactionId: null,
      source: 'dashboard',
      action: 'issue.acknowledge',
      actorUserId: persona.user.id,
      actorLabel: persona.user.globalName ?? persona.user.username,
      outcome: 'ok',
      summary: `Acknowledged issue: ${target.title} (simulated).`,
      detail: { issueId: target.id, ruleKey: target.ruleKey, fixture: true },
      createdAt: nowIso,
    });

    return {
      issue: { ...target },
      issues: [...detail.issues],
      auditEvents: [...detail.auditEvents],
    };
  }

  async reopenIssue(
    guildId: string,
    issueId: string,
  ): Promise<{ issue: GuildIssue; issues: GuildIssue[]; auditEvents: AuditRecord[] }> {
    this.assertGuildAllowed(guildId);
    const detail = this.detailsByGuild[guildId];
    if (!detail || !detail.issues) {
      throw new AdapterError(404, 'ISSUE_NOT_FOUND', 'Issue not found.');
    }
    const target = detail.issues.find((i) => i.id === issueId);
    if (!target) {
      throw new AdapterError(404, 'ISSUE_NOT_FOUND', 'Issue not found for this server.');
    }
    const nowIso = new Date().toISOString();
    const persona = FIXTURE_PERSONAS[this.personaId];
    const auditId = `fixture-reopen-${Date.now()}`;
    target.status = 'reopened';
    target.reopenedAt = nowIso;
    target.resolvedAt = null;
    target.acknowledgedAt = null;
    target.acknowledgedByUserId = null;
    target.lastAuditEventId = auditId;

    detail.auditEvents.unshift({
      id: auditId,
      guildId,
      interactionId: null,
      source: 'dashboard',
      action: 'issue.reopen',
      actorUserId: persona.user.id,
      actorLabel: persona.user.globalName ?? persona.user.username,
      outcome: 'ok',
      summary: `Reopened issue for tracking: ${target.title} (simulated).`,
      detail: { issueId: target.id, ruleKey: target.ruleKey, fixture: true },
      createdAt: nowIso,
    });

    return {
      issue: { ...target },
      issues: [...detail.issues],
      auditEvents: [...detail.auditEvents],
    };
  }

  async getDiscordAuditLog(guildId: string): Promise<DiscordNativeAuditResponse> {
    this.assertGuildAllowed(guildId);
    if (this.reviewState === 'not_installed') {
      return {
        guildId,
        status: 'not_installed',
        retentionNote: 'Discord retains native server audit logs for up to 45 days and requires View Audit Log or Administrator.',
        message: 'Intendant is not installed on this server.',
        entries: [],
      };
    }
    if (this.reviewState === 'unavailable') {
      return {
        guildId,
        status: 'unavailable',
        retentionNote: 'Discord retains native server audit logs for up to 45 days.',
        message: 'Simulated Discord REST outage prevented loading native audit logs.',
        entries: [],
      };
    }
    return FIXTURE_DISCORD_AUDIT_LOGS[guildId] ?? {
      guildId,
      status: 'unavailable',
      retentionNote: 'Discord retains native server audit logs for up to 45 days.',
      message: 'No simulated Discord audit log fixture defined.',
      entries: [],
    };
  }

  async getNotificationsWorkspace(guildId: string): Promise<NotificationsWorkspaceResponse> {
    this.assertGuildAllowed(guildId);
    const workspace = this.notificationsByGuild[guildId];
    if (!workspace) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }
    if (this.reviewState === 'not_installed') {
      return {
        ...workspace,
        channelsStatus: 'not_installed',
        availableChannels: [],
        channelsNote: 'Intendant is not installed on this server yet, so staff channels cannot be verified.',
      };
    }
    return deepClone(workspace);
  }

  async updateNotificationPreferences(
    guildId: string,
    patch: Partial<NotificationPreferences>,
  ): Promise<{ preferences: NotificationPreferences }> {
    this.assertGuildAllowed(guildId);
    const workspace = this.notificationsByGuild[guildId];
    if (!workspace) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }
    workspace.preferences = {
      ...workspace.preferences,
      ...patch,
      guildId,
      updatedAt: new Date().toISOString(),
    };
    return { preferences: { ...workspace.preferences } };
  }

  async markNotificationRead(
    guildId: string,
    notificationId: string,
  ): Promise<{ ok: boolean; unreadCount: number }> {
    this.assertGuildAllowed(guildId);
    const workspace = this.notificationsByGuild[guildId];
    if (!workspace) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }
    const nowIso = new Date().toISOString();
    for (const item of workspace.inbox) {
      if (notificationId === 'all' || item.id === notificationId) {
        item.readAt = item.readAt ?? nowIso;
      }
    }
    workspace.unreadCount = workspace.inbox.filter((i) => !i.readAt).length;
    if (this.detailsByGuild[guildId]) {
      this.detailsByGuild[guildId].unreadNotificationCount = workspace.unreadCount;
    }
    return { ok: true, unreadCount: workspace.unreadCount };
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
    this.assertGuildAllowed(guildId);
    const workspace = this.notificationsByGuild[guildId];
    if (!workspace) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }

    if (payload?.reconcileDeliveryId && payload.reconcileAction === 'mark_confirmed') {
      const target = workspace.deliveries.find((d) => d.id === payload.reconcileDeliveryId);
      if (target) {
        target.status = 'sent';
        target.errorMessage = null;
        target.updatedAt = new Date().toISOString();
      }
      return { ok: true, status: 'sent', deliveries: deepClone(workspace.deliveries) };
    }

    if (!workspace.preferences.staffChannelEnabled || workspace.preferences.cadence === 'disabled') {
      throw new AdapterError(
        409,
        'DELIVERY_DISABLED',
        'Staff-channel delivery is disabled. Enable it in Delivery & Channel before sending.',
      );
    }

    if (guildId === '200000000000000002') {
      throw new AdapterError(
        409,
        'BOT_ADMINISTRATOR_REQUIRED',
        'Discord must verify Administrator before Intendant can post to a staff channel.',
      );
    }

    const channelId = payload?.channelId ?? workspace.preferences.staffChannelId ?? '';
    const ch = workspace.availableChannels.find((c) => c.id === channelId);
    if (!ch) {
      throw new AdapterError(403, 'CHANNEL_ACCESS_DENIED', 'Select a verified visible channel first.');
    }

    const nowIso = new Date().toISOString();
    const record: NotificationDeliveryRecord = {
      id: `del_sim_${Date.now()}`,
      guildId,
      destinationType: 'staff_channel',
      destinationId: ch.id,
      destinationLabel: `#${ch.name}`,
      category,
      payloadSummary:
        category === 'test'
          ? `Simulated test notification to #${ch.name}`
          : workspace.digestPreview.headline,
      allowedRoleIds: workspace.preferences.allowRoleMentions,
      status: 'sent',
      providerMessageId: `sim_msg_${Date.now()}`,
      errorMessage: null,
      attemptCount: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    workspace.deliveries.unshift(record);
    return {
      ok: true,
      status: 'sent',
      messageId: record.providerMessageId ?? undefined,
      deliveries: deepClone(workspace.deliveries),
    };
  }

  async getGuildMembers(guildId: string): Promise<GuildMembersResponse> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    this.assertGuildAllowed(guildId);
    if (this.reviewState === 'not_installed') {
      return {
        guild: { id: guildId, name: this.detailsByGuild[guildId]?.guild.name ?? 'Server', iconHash: null },
        status: 'not_installed',
        coverageNote: 'Intendant is not installed on this server yet.',
        intentRequirementNote: 'Full member enumeration requires bot installation and the Discord Server Members intent.',
        checkedAt: '2026-12-04T19:42:00Z (simulated)',
        members: [],
        hasMore: false,
        nextAfter: null,
        visibleChannels: [],
        roles: [],
      };
    }
    if (this.reviewState === 'unavailable') {
      return {
        guild: { id: guildId, name: this.detailsByGuild[guildId]?.guild.name ?? 'Server', iconHash: null },
        status: 'missing_intent_or_permissions',
        coverageNote: 'Simulated 403 missing Server Members Intent (GUILD_MEMBERS).',
        intentRequirementNote: 'Enable the privileged Server Members Intent in Discord Developer Portal -> Bot.',
        checkedAt: '2026-12-04T19:42:00Z (simulated)',
        members: [],
        hasMore: false,
        nextAfter: null,
        visibleChannels: [],
        roles: [],
      };
    }
    const members = FIXTURE_MEMBERS[guildId];
    if (!members) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }
    return deepClone(members);
  }

  async getMemberChannelAccess(
    guildId: string,
    memberId: string,
    channelId: string,
  ): Promise<MemberChannelAccessResponse> {
    this.assertGuildAllowed(guildId);
    const result = evaluateFixtureMemberAccess(guildId, memberId, channelId);
    if (!result) {
      throw new AdapterError(
        403,
        'CHANNEL_ACCESS_DENIED',
        'Channel access explanation is withheld because your account cannot view this channel.',
      );
    }
    return result;
  }

  private appearanceSnapshot(appearance: GuildAppearanceResponse, guildId: string): GuildAppearanceResponse {
    const webhookOptions = (this.embedsByGuild[guildId]?.webhooks ?? []).map(({ id, name }) => ({ id, name }));
    return deepClone({ ...appearance, webhookOptions });
  }

  async getGuildAppearance(guildId: string): Promise<GuildAppearanceResponse> {
    this.assertGuildAllowed(guildId);
    const app = this.appearanceByGuild[guildId];
    if (!app) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }
    return this.appearanceSnapshot(app, guildId);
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
    this.assertGuildAllowed(guildId);
    const current = this.appearanceByGuild[guildId];
    if (!current) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }

    const hasNickPatch = Object.prototype.hasOwnProperty.call(patch, 'botNickname');
    const hasProfilePatch = Boolean(patch.botProfile);

    if (hasNickPatch || hasProfilePatch) {
      if (!current.botProfile.editable) {
        throw new AdapterError(
          409,
          'BOT_ADMINISTRATOR_REQUIRED',
          'Discord must verify Administrator before Intendant can change its server bot profile.',
        );
      }
      const outcomes: Record<string, { status: 'updated' | 'unchanged' | 'unsupported_or_restricted' | 'failed'; message: string }> = {
        ...(current.botProfile.lastFieldOutcomes ?? {}),
      };
      const nextNick =
        patch.botProfile && Object.prototype.hasOwnProperty.call(patch.botProfile, 'nick')
          ? patch.botProfile.nick
          : hasNickPatch
            ? patch.botNickname
            : current.botProfile.nick;
      current.botNickname.current = nextNick ? nextNick.trim().slice(0, 32) : null;
      current.botProfile.nick = current.botNickname.current;
      if (hasNickPatch || (patch.botProfile && Object.prototype.hasOwnProperty.call(patch.botProfile, 'nick'))) {
        outcomes.nick = {
          status: 'updated',
          message: current.botProfile.nick ? 'Server nickname verified via simulated read-back.' : 'Server nickname cleared (simulated).',
        };
      }
      if (patch.botProfile && Object.prototype.hasOwnProperty.call(patch.botProfile, 'bio')) {
        current.botProfile.bio = patch.botProfile.bio ? patch.botProfile.bio.trim().slice(0, 190) : null;
        outcomes.bio = { status: 'updated', message: 'Server bio verified via simulated read-back.' };
      }
      if (patch.botProfile?.avatarAssetId) {
        const asset = current.mediaAssets.find((a) => a.id === patch.botProfile?.avatarAssetId);
        if (asset) current.botProfile.avatarUrl = asset.previewUrl;
        outcomes.avatar = { status: 'updated', message: 'Per-server bot avatar verified (simulated).' };
      } else if (patch.botProfile && Object.prototype.hasOwnProperty.call(patch.botProfile, 'avatarDataUri')) {
        current.botProfile.avatarUrl = patch.botProfile.avatarDataUri || null;
        outcomes.avatar = {
          status: 'updated',
          message: current.botProfile.avatarUrl ? 'Per-server bot avatar verified (simulated).' : 'Per-server bot avatar cleared (simulated).',
        };
      }
      if (patch.botProfile?.bannerAssetId) {
        const asset = current.mediaAssets.find((a) => a.id === patch.botProfile?.bannerAssetId);
        if (asset) current.botProfile.bannerUrl = asset.previewUrl;
        outcomes.banner = { status: 'updated', message: 'Per-server bot banner verified (simulated).' };
      } else if (patch.botProfile && Object.prototype.hasOwnProperty.call(patch.botProfile, 'bannerDataUri')) {
        current.botProfile.bannerUrl = patch.botProfile.bannerDataUri || null;
        outcomes.banner = {
          status: 'updated',
          message: current.botProfile.bannerUrl ? 'Per-server bot banner verified (simulated).' : 'Per-server bot banner cleared (simulated).',
        };
      }
      current.botProfile.verifiedAt = new Date().toISOString();
      current.botProfile.lastFieldOutcomes = outcomes;
    }

    if (patch.customBackgroundUrl) {
      if (!isValidSafeExternalUrl(patch.customBackgroundUrl, false) || /\.svg(?:$|\?)/i.test(patch.customBackgroundUrl)) {
        throw new AdapterError(
          400,
          'INVALID_ASSET_URL',
          'Custom background URL must be a safe HTTPS image URL (SVG and non-HTTPS URLs are blocked).',
        );
      }
    }

    const { botNickname: _ignoredNick, botProfile: _ignoredProfile, ...stylePatch } = patch;
    void _ignoredNick;
    void _ignoredProfile;
    const hasStyleUpdates = Object.keys(stylePatch).length > 0;
    if (hasStyleUpdates) {
      current.settings = {
        ...current.settings,
        ...stylePatch,
        guildId,
        version: current.settings.version + 1,
        updatedAt: new Date().toISOString(),
      };
    }
    return this.appearanceSnapshot(current, guildId);
  }

  async resetGuildAppearance(guildId: string): Promise<GuildAppearanceResponse> {
    this.assertGuildAllowed(guildId);
    const current = this.appearanceByGuild[guildId];
    if (!current) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }
    current.settings = {
      guildId,
      version: current.settings.version + 1,
      presetId: 'neutral_graphite',
      surfaceStyle: 'solid',
      backgroundPattern: 'none',
      customBackgroundUrl: null,
      avatarFrame: 'rounded',
      profileEffect: 'none',
      reducedMotionFallback: true,
      updatedByUserId: FIXTURE_PERSONAS[this.personaId].user.id,
      updatedAt: new Date().toISOString(),
    };
    return this.appearanceSnapshot(current, guildId);
  }

  // --- Embed Studio, Webhooks, Sender Profiles & Media ---

  async getEmbedsWorkspace(guildId: string): Promise<EmbedsWorkspaceResponse> {
    if (this.reviewState === 'loading') await new Promise(() => {});
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    if (this.reviewState === 'not_installed') {
      return {
        ...deepClone(ws),
        channelsStatus: 'not_installed',
        availableChannels: [],
        channelsNote: 'Intendant is not installed on this server yet.',
      };
    }
    return deepClone(ws);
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
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new AdapterError(400, 'EMBED_VALIDATION_FAILED', 'Template name is required.');
    }
    const mode = input.messageMode ?? 'classic';
    const payload = deepClone(input.payload ?? emptyDraft());
    const sampleVars = { ...(input.sampleVars ?? {}) };
    const check = validateAndRenderEmbedDraft({
      messageMode: mode,
      draft: payload,
      variables: sampleVars,
      mediaAssets: ws.mediaAssets,
    });
    // Unpublished templates can hold incomplete work, just like the Worker store.
    if (!check.valid && input.publishInitialRevision) {
      throw new AdapterError(400, 'EMBED_VALIDATION_FAILED', check.errors[0]?.message ?? 'Invalid template payload.');
    }
    const nowIso = new Date().toISOString();
    const id = `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const user = FIXTURE_PERSONAS[this.personaId].user;
    const rev: EmbedTemplateRevision | null = input.publishInitialRevision
      ? {
          id: `rev_${id}_1`,
          guildId,
          templateId: id,
          version: 1,
          messageMode: mode,
          payload,
          sampleVars,
          changeNote: 'Initial revision',
          createdByUserId: user.id,
          createdAt: nowIso,
        }
      : null;
    const template: EmbedTemplateRecord = {
      id,
      guildId,
      name: cleanName,
      description: input.description ?? null,
      category: input.category ?? 'custom',
      messageMode: mode,
      draftPayload: payload,
      draftSampleVars: sampleVars,
      publishedRevisionId: rev ? rev.id : null,
      publishedVersion: rev ? 1 : 0,
      archivedAt: null,
      createdByUserId: user.id,
      updatedByUserId: user.id,
      createdAt: nowIso,
      updatedAt: nowIso,
      revisions: rev ? [rev] : [],
    };
    ws.templates.unshift(template);
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { template: deepClone(template), templates: deepClone(ws.templates) };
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
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const target = ws.templates.find((t) => t.id === templateId);
    if (!target) throw new AdapterError(404, 'UNKNOWN', 'Template not found.');

    if (patch.name !== undefined) target.name = patch.name.trim() || target.name;
    if (patch.description !== undefined) target.description = patch.description;
    if (patch.category !== undefined) target.category = patch.category;
    if (patch.messageMode !== undefined) target.messageMode = patch.messageMode;
    if (patch.draftPayload !== undefined) target.draftPayload = deepClone(patch.draftPayload);
    if (patch.draftSampleVars !== undefined) target.draftSampleVars = { ...patch.draftSampleVars };
    if (patch.archived !== undefined) {
      target.archivedAt = patch.archived ? new Date().toISOString() : null;
    }
    target.updatedAt = new Date().toISOString();
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { template: deepClone(target), templates: deepClone(ws.templates) };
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
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const target = ws.templates.find((t) => t.id === templateId);
    if (!target) throw new AdapterError(404, 'UNKNOWN', 'Template not found.');

    const mode = input?.messageMode ?? target.messageMode;
    const payload = deepClone(input?.draftPayload ?? target.draftPayload);
    const sampleVars = { ...(input?.draftSampleVars ?? target.draftSampleVars) };

    const validation = validateAndRenderEmbedDraft({
      messageMode: mode,
      draft: payload,
      variables: sampleVars,
      mediaAssets: ws.mediaAssets,
    });
    if (!validation.valid) {
      throw new AdapterError(
        400,
        'EMBED_VALIDATION_FAILED',
        validation.errors[0]?.message ?? 'Template has validation errors.',
      );
    }

    const nowIso = new Date().toISOString();
    const nextVersion = target.publishedVersion + 1;
    const rev: EmbedTemplateRevision = {
      id: `rev_${target.id}_v${nextVersion}_${Date.now()}`,
      guildId,
      templateId: target.id,
      version: nextVersion,
      messageMode: mode,
      payload,
      sampleVars,
      changeNote: input?.changeNote?.trim() || null,
      createdByUserId: FIXTURE_PERSONAS[this.personaId].user.id,
      createdAt: nowIso,
    };

    target.messageMode = mode;
    target.draftPayload = payload;
    target.draftSampleVars = sampleVars;
    target.publishedVersion = nextVersion;
    target.publishedRevisionId = rev.id;
    target.updatedAt = nowIso;
    target.revisions.unshift(rev);

    // Update latestPublishedVersion indicator on social rules pinned to earlier revisions
    const social = this.socialByGuild[guildId];
    if (social) {
      for (const r of social.rules) {
        if (r.templateId === target.id) {
          r.latestPublishedVersion = nextVersion;
        }
      }
    }
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { template: deepClone(target), revision: deepClone(rev), templates: deepClone(ws.templates) };
  }

  async duplicateEmbedTemplate(
    guildId: string,
    templateId: string,
  ): Promise<{ template: EmbedTemplateRecord; templates: EmbedTemplateRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const source = ws.templates.find((t) => t.id === templateId);
    if (!source) throw new AdapterError(404, 'UNKNOWN', 'Template not found.');
    const nowIso = new Date().toISOString();
    const copyId = `tpl_copy_${Date.now()}`;
    const copy: EmbedTemplateRecord = {
      ...deepClone(source),
      id: copyId,
      name: `${source.name} (Copy)`,
      publishedRevisionId: null,
      publishedVersion: 0,
      archivedAt: null,
      revisions: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    ws.templates.unshift(copy);
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { template: deepClone(copy), templates: deepClone(ws.templates) };
  }

  async exportEmbedTemplate(guildId: string, templateId: string): Promise<Record<string, unknown>> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const target = ws.templates.find((t) => t.id === templateId);
    if (!target) throw new AdapterError(404, 'UNKNOWN', 'Template not found.');
    return exportPortableTemplate({
      name: target.name,
      description: target.description,
      category: target.category,
      messageMode: target.messageMode,
      payload: target.draftPayload,
      sampleVars: target.draftSampleVars,
    }) as unknown as Record<string, unknown>;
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
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const tpl = ws.templates.find((t) => t.id === input.templateId);
    if (!input.draft && !tpl) throw new AdapterError(404, 'UNKNOWN', 'Template not found.');
    if (input.draft && !input.idempotencyKey) throw new AdapterError(400, 'UNKNOWN', 'Missing direct send key.');
    const directId = input.draft ? 'compose_' + input.idempotencyKey : null;
    if (directId) {
      const prior = ws.publications.find((item) => item.templateId === directId);
      if (prior) return { ok: true, deduplicated: true, publication: deepClone(prior), publications: deepClone(ws.publications) };
    }

    const ch = ws.availableChannels.find((c) => c.id === input.channelId);
    if (!ch) throw new AdapterError(403, 'CHANNEL_ACCESS_DENIED', 'Selected channel could not be verified.');

    if (input.senderMode === 'bot' && !ch.botCanSend) {
      throw new AdapterError(
        409,
        'BOT_ADMINISTRATOR_REQUIRED',
        'Discord must verify Administrator before Intendant can post as the bot in this channel.',
      );
    }

    const rev =
      (input.revisionId ? tpl?.revisions.find((r) => r.id === input.revisionId) : tpl?.revisions[0]) ?? null;
    const mode = input.messageMode ?? rev?.messageMode ?? tpl?.messageMode;
    const draft = input.draft ?? rev?.payload ?? tpl?.draftPayload;
    if (!mode || !draft) throw new AdapterError(400, 'UNKNOWN', 'Invalid message draft.');
    const vars = { ...(rev?.sampleVars ?? tpl?.draftSampleVars), ...(input.variables ?? {}) };

    const validation = validateAndRenderEmbedDraft({
      messageMode: mode,
      draft,
      variables: vars,
      senderMode: input.senderMode,
      mediaAssets: ws.mediaAssets,
    });
    if (!validation.valid) {
      throw new AdapterError(400, 'EMBED_VALIDATION_FAILED', validation.errors[0]?.message ?? 'Invalid payload.');
    }

    const profile = input.senderProfileId
      ? ws.senderProfiles.find((p) => p.id === input.senderProfileId)
      : null;
    const hook = input.webhookId ? ws.webhooks.find((w) => w.id === input.webhookId) : null;
    if ((input.senderMode === 'managed_webhook' || input.senderMode === 'existing_webhook') && !hook) {
      throw new AdapterError(400, 'WEBHOOK_VERIFICATION_FAILED', 'Select a verified webhook before publishing.');
    }

    const nowIso = new Date().toISOString();
    const msgId = `88000${Date.now()}`;
    const targetChannel = input.threadId || ch.id;
    const pub: EmbedPublicationRecord = {
      id: `pub_${Date.now()}`,
      guildId,
      templateId: tpl?.id ?? directId!,
      revisionId: rev?.id ?? tpl?.publishedRevisionId ?? directId ?? 'draft',
      revisionVersion: rev?.version ?? tpl?.publishedVersion ?? 0,
      messageMode: mode,
      isTest: Boolean(input.isTest),
      channelId: ch.id,
      channelName: ch.name,
      threadId: input.threadId ?? null,
      threadName: input.threadId ? (ws.availableChannels.find((c) => c.id === input.threadId)?.name ?? 'thread') : null,
      senderMode: input.senderMode,
      webhookId: hook?.id ?? null,
      senderProfileId: profile?.id ?? null,
      senderNameSnapshot: input.senderNameOverride?.trim() || profile?.name || hook?.name || 'Intendant',
      senderAvatarUrl: input.senderAvatarOverride?.trim() || profile?.avatarUrl || hook?.avatarUrl || null,
      allowedRoleIds: input.allowedRoleIds ?? [],
      status: 'sent',
      discordMessageId: msgId,
      discordMessageUrl: `https://discord.com/channels/${guildId}/${targetChannel}/${msgId}`,
      errorCode: null,
      errorMessage: null,
      actionableHint: null,
      renderedSummary: validation.rendered.embeds[0]?.title || validation.rendered.content.slice(0, 80) || tpl?.name || 'Direct message',
      actorUserId: FIXTURE_PERSONAS[this.personaId].user.id,
      actorLabel: FIXTURE_PERSONAS[this.personaId].user.globalName ?? 'Operator',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    ws.publications.unshift(pub);
    return { ok: true, publication: deepClone(pub), publications: deepClone(ws.publications) };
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
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const target = ws.publications.find((p) => p.id === publicationId);
    if (!target) throw new AdapterError(404, 'UNKNOWN', 'Publication not found.');
    const tpl = ws.templates.find((t) => t.id === target.templateId);
    const nextRev = tpl?.revisions.find((r) => r.id === (input?.revisionId ?? tpl.publishedRevisionId));
    const nextMode = nextRev?.messageMode ?? tpl?.messageMode ?? target.messageMode;
    if (nextMode !== target.messageMode) {
      return {
        ok: false,
        code: 'COMPONENTS_V2_MODE_IMMUTABLE',
        error: 'Discord does not allow switching a posted message between Classic embeds and Components V2 in place. Delete this message or publish a new one.',
        publication: deepClone(target),
        publications: deepClone(ws.publications),
      };
    }
    target.status = 'edited';
    if (nextRev) {
      target.revisionId = nextRev.id;
      target.revisionVersion = nextRev.version;
    }
    target.updatedAt = new Date().toISOString();
    return { ok: true, publication: deepClone(target), publications: deepClone(ws.publications) };
  }

  async deleteEmbedPublication(
    guildId: string,
    publicationId: string,
  ): Promise<{ ok: boolean; publication: EmbedPublicationRecord; publications: EmbedPublicationRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const target = ws.publications.find((p) => p.id === publicationId);
    if (!target) throw new AdapterError(404, 'UNKNOWN', 'Publication not found.');
    target.status = 'deleted';
    target.updatedAt = new Date().toISOString();
    return { ok: true, publication: deepClone(target), publications: deepClone(ws.publications) };
  }

  async reconcileEmbedPublication(
    guildId: string,
    publicationId: string,
  ): Promise<{ ok: boolean; publications: EmbedPublicationRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const target = ws.publications.find((p) => p.id === publicationId);
    if (target) {
      target.status = 'failed';
      target.errorCode = 'RECONCILED_MANUAL';
      target.actionableHint = 'Marked reconciled by manager in fixture mode.';
      target.updatedAt = new Date().toISOString();
    }
    return { ok: true, publications: deepClone(ws.publications) };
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
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const tpl = ws.templates.find((t) => t.id === input.templateId);
    const nowIso = new Date().toISOString();
    ws.scheduledJobs.unshift({
      id: `sched_${Date.now()}`,
      guildId,
      templateId: input.templateId,
      revisionId: input.revisionId ?? tpl?.publishedRevisionId ?? 'rev_1',
      channelId: input.channelId,
      channelName: input.channelName,
      threadId: input.threadId ?? null,
      senderMode: input.senderMode,
      webhookId: input.webhookId ?? null,
      senderProfileId: input.senderProfileId ?? null,
      allowedRoleIds: input.allowedRoleIds ?? [],
      timezone: input.timezone || 'UTC',
      nextRunAt: input.nextRunAt,
      recurrence: input.recurrence,
      status: 'scheduled',
      lastRunAt: null,
      lastPublicationId: null,
      lastError: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return { ok: true, scheduledJobs: deepClone(ws.scheduledJobs) };
  }

  async updateScheduledPublication(
    guildId: string,
    jobId: string,
    status: 'paused' | 'scheduled',
  ): Promise<{ ok: boolean; scheduledJobs: ScheduledPublicationRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const target = ws.scheduledJobs.find((j) => j.id === jobId);
    if (target) {
      target.status = status;
      target.updatedAt = new Date().toISOString();
    }
    return { ok: true, scheduledJobs: deepClone(ws.scheduledJobs) };
  }

  async deleteScheduledPublication(
    guildId: string,
    jobId: string,
  ): Promise<{ ok: boolean; scheduledJobs: ScheduledPublicationRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    ws.scheduledJobs = ws.scheduledJobs.filter((j) => j.id !== jobId);
    return { ok: true, scheduledJobs: deepClone(ws.scheduledJobs) };
  }

  async createManagedWebhook(
    guildId: string,
    input: { channelId: string; name: string; avatarDataUri?: string | null },
  ): Promise<{ webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const ch = ws.availableChannels.find((c) => c.id === input.channelId);
    if (!ch || !ch.botCanManageWebhooks) {
      throw new AdapterError(409, 'BOT_ADMINISTRATOR_REQUIRED', 'Manage Webhooks permission is required on this channel.');
    }
    const nowIso = new Date().toISOString();
    const webhook: GuildWebhookRecord = {
      id: `wh_managed_${Date.now()}`,
      guildId,
      channelId: ch.id,
      channelName: ch.name,
      discordWebhookId: `7${Date.now().toString().slice(-17)}`,
      name: input.name.trim() || 'Intendant Webhook',
      avatarUrl: null,
      managedByIntendant: true,
      status: 'active',
      verifiedAt: nowIso,
      rotatedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    ws.webhooks.unshift(webhook);
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { webhook: deepClone(webhook), webhooks: deepClone(ws.webhooks) };
  }

  async verifyExistingWebhook(
    guildId: string,
    input: { webhookUrl: string; label?: string },
  ): Promise<{ webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const match = input.webhookUrl.trim().match(/^https:\/\/discord\.com\/api\/webhooks\/(\d{17,20})\/[A-Za-z0-9_-]{20,}$/);
    if (!match) {
      throw new AdapterError(400, 'WEBHOOK_VERIFICATION_FAILED', 'Enter a valid Discord webhook URL (https://discord.com/api/webhooks/{id}/{token}).');
    }
    const firstChannel = ws.availableChannels[0];
    const nowIso = new Date().toISOString();
    const webhook: GuildWebhookRecord = {
      id: `wh_existing_${Date.now()}`,
      guildId,
      channelId: firstChannel?.id ?? `${guildId.slice(0, 15)}901`,
      channelName: firstChannel?.name ?? 'general',
      discordWebhookId: match[1],
      name: input.label?.trim() || 'Verified Webhook',
      avatarUrl: null,
      managedByIntendant: false,
      status: 'active',
      verifiedAt: nowIso,
      rotatedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    ws.webhooks.unshift(webhook);
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { webhook: deepClone(webhook), webhooks: deepClone(ws.webhooks) };
  }

  async updateWebhook(
    guildId: string,
    webhookId: string,
    patch: { name?: string; status?: 'active' | 'disabled'; rotateTokenUrl?: string; avatarDataUri?: string },
  ): Promise<{ webhook: GuildWebhookRecord; webhooks: GuildWebhookRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const target = ws.webhooks.find((w) => w.id === webhookId);
    if (!target) throw new AdapterError(404, 'UNKNOWN', 'Webhook not found.');
    if (patch.name !== undefined) target.name = patch.name.trim() || target.name;
    if (patch.status !== undefined) target.status = patch.status;
    if (patch.rotateTokenUrl) target.rotatedAt = new Date().toISOString();
    target.updatedAt = new Date().toISOString();
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { webhook: deepClone(target), webhooks: deepClone(ws.webhooks) };
  }

  async deleteWebhook(
    guildId: string,
    webhookId: string,
  ): Promise<{ ok: boolean; webhooks: GuildWebhookRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    ws.webhooks = ws.webhooks.filter((w) => w.id !== webhookId);
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { ok: true, webhooks: deepClone(ws.webhooks) };
  }

  async saveSenderProfile(
    guildId: string,
    input: { id?: string; name: string; avatarUrl?: string | null; defaultWebhookId?: string | null },
  ): Promise<{ profile: SenderProfileRecord; senderProfiles: SenderProfileRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    if (input.avatarUrl && !isValidSafeExternalUrl(input.avatarUrl, false)) {
      throw new AdapterError(400, 'INVALID_ASSET_URL', 'Sender avatar URL must be a valid public HTTPS image URL.');
    }
    const nowIso = new Date().toISOString();
    let profile: SenderProfileRecord;
    if (input.id) {
      const existing = ws.senderProfiles.find((p) => p.id === input.id);
      if (!existing) throw new AdapterError(404, 'UNKNOWN', 'Sender profile not found.');
      existing.name = input.name.trim() || existing.name;
      existing.avatarUrl = input.avatarUrl ?? null;
      existing.defaultWebhookId = input.defaultWebhookId ?? null;
      existing.updatedAt = nowIso;
      profile = existing;
    } else {
      profile = {
        id: `sp_${Date.now()}`,
        guildId,
        name: input.name.trim() || 'Sender Identity',
        avatarUrl: input.avatarUrl ?? null,
        defaultWebhookId: input.defaultWebhookId ?? null,
        updatedAt: nowIso,
      };
      ws.senderProfiles.unshift(profile);
    }
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { profile: deepClone(profile), senderProfiles: deepClone(ws.senderProfiles) };
  }

  async deleteSenderProfile(
    guildId: string,
    profileId: string,
  ): Promise<{ ok: boolean; senderProfiles: SenderProfileRecord[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    ws.senderProfiles = ws.senderProfiles.filter((p) => p.id !== profileId);
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { ok: true, senderProfiles: deepClone(ws.senderProfiles) };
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
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const nowIso = new Date().toISOString();
    if (input.sourceType === 'external_url') {
      if (!input.externalUrl || !isValidSafeExternalUrl(input.externalUrl, false)) {
        throw new AdapterError(400, 'INVALID_ASSET_URL', 'Enter a safe public HTTPS image URL.');
      }
    }
    const id = `media_${Date.now()}`;
    const previewUrl =
      input.externalUrl ??
      input.dataUri ??
      'https://cdn.example.com/alder/live-card.png';
    const discordFetchUrl =
      input.externalUrl ?? `https://cdn.example.com/media/${id}.png`;
    const asset: GuildMediaAsset = {
      id,
      guildId,
      name: input.name.trim() || 'Guild Media Asset',
      kind: input.kind,
      sourceType: input.sourceType,
      previewUrl,
      discordFetchUrl,
      contentType: 'image/png',
      byteSize: input.dataUri ? Math.floor(input.dataUri.length * 0.75) : 32000,
      width: input.kind === 'branded_card' ? 1200 : 512,
      height: input.kind === 'branded_card' ? 630 : 512,
      cardConfig: input.cardConfig ?? null,
      createdAt: nowIso,
    };
    ws.mediaAssets.unshift(asset);
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { asset: deepClone(asset), mediaAssets: deepClone(ws.mediaAssets) };
  }

  async deleteGuildMedia(
    guildId: string,
    assetId: string,
  ): Promise<{ ok: boolean; mediaAssets: GuildMediaAsset[] }> {
    this.assertGuildAllowed(guildId);
    const ws = this.embedsByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    ws.mediaAssets = ws.mediaAssets.filter((a) => a.id !== assetId);
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    return { ok: true, mediaAssets: deepClone(ws.mediaAssets) };
  }

  // --- Social Alerts ---

  async getSocialWorkspace(guildId: string): Promise<SocialWorkspaceResponse> {
    if (this.reviewState === 'loading') await new Promise(() => {});
    this.assertGuildAllowed(guildId);
    const ws = this.socialByGuild[guildId];
    if (!ws) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    this.syncSharedAssetsAcrossWorkspaces(guildId);
    if (this.reviewState === 'not_installed') {
      return {
        ...deepClone(ws),
        channelsStatus: 'not_installed',
        availableChannels: [],
        channelsNote: 'Intendant is not installed on this server yet.',
      };
    }
    return deepClone(ws);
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
    this.assertGuildAllowed(guildId);
    const social = this.socialByGuild[guildId];
    const embeds = this.embedsByGuild[guildId];
    if (!social || !embeds) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const rawSource = input.sourceInput.trim();
    if (!rawSource) {
      throw new AdapterError(400, 'INVALID_SOCIAL_SOURCE', 'Enter a creator handle, channel ID, or feed URL.');
    }
    if (input.provider === 'rss' && !isValidSafeExternalUrl(rawSource, true)) {
      throw new AdapterError(400, 'INVALID_SOCIAL_SOURCE', 'Blocked unsafe or local feed URL.');
    }
    const ch = embeds.availableChannels.find((c) => c.id === input.channelId);
    if (!ch) throw new AdapterError(403, 'CHANNEL_ACCESS_DENIED', 'Select a verified visible channel.');

    const cap = social.capabilities.find((c) => c.provider === input.provider);
    const handleClean = rawSource.replace(/^https?:\/\//i, '').replace(/^@/, '').slice(0, 48);
    const nowIso = new Date().toISOString();
    const rule: SocialAlertRuleRecord = {
      id: `rule_${Date.now()}`,
      guildId,
      sourceId: `src_${input.provider}_${Date.now()}`,
      provider: input.provider,
      name: input.name?.trim() || `${cap?.label ?? input.provider} · ${handleClean}`,
      enabled: true,
      eventTypes: input.eventTypes?.length ? input.eventTypes : [cap?.eventTypes[0]?.id ?? 'post'],
      channelId: ch.id,
      channelName: input.channelName ?? ch.name,
      threadId: input.threadId ?? null,
      templateId: 'alert_tpl_' + crypto.randomUUID(),
      revisionId: 'alert_rev_' + crypto.randomUUID(),
      pinnedVersion: 1,
      latestPublishedVersion: 1,
      message: input.message ?? socialMessagePreset(input.provider),
      senderMode: input.senderMode,
      youtubeSenderName: input.youtubeSenderName,
      webhookId: input.webhookId ?? null,
      senderProfileId: input.senderProfileId ?? null,
      senderNameOverride: input.senderNameOverride ?? null,
      senderAvatarOverride: input.senderAvatarOverride ?? null,
      allowRoleMentions: input.allowRoleMentions ?? [],
      authorFilter: input.authorFilter ?? null,
      keywordFilters: input.keywordFilters ?? [],
      cooldownSeconds: input.cooldownSeconds ?? 60,
      offlineEditEnabled: Boolean(input.offlineEditEnabled),
      lastReceivedAt: null,
      lastDeliveredAt: null,
      lastError: null,
      updatedAt: nowIso,
      source: {
        id: `src_${input.provider}_${Date.now()}`,
        provider: input.provider,
        externalId: handleClean,
        handle: handleClean,
        displayName: handleClean,
        canonicalUrl: rawSource.startsWith('http') ? rawSource : `https://example.com/${handleClean}`,
        avatarUrl: input.provider === 'youtube' && !handleClean.toLowerCase().includes('noavatar')
          ? 'https://yt3.googleusercontent.com/dM4aclyhVTRnaIeN8NJRlhr26-_mNzS2NE0ucg2TuT67zThP3p1XZxDRTXG0XF4OdKAJFlfusQ=s96-c-k-c0x00ffffff-no-rj'
          : undefined,
        subscriptionStatus: cap?.ready ? 'active' : 'setup_required',
        leaseExpiresAt: null,
        lastEventAt: null,
        lastCheckedAt: nowIso,
        lastError: null,
      },
    };
    social.rules.unshift(rule);
    return { rule: deepClone(rule), rules: deepClone(social.rules) };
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
    this.assertGuildAllowed(guildId);
    const social = this.socialByGuild[guildId];
    const embeds = this.embedsByGuild[guildId];
    if (!social || !embeds) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const target = social.rules.find((r) => r.id === ruleId);
    if (!target) throw new AdapterError(404, 'UNKNOWN', 'Rule not found.');
    if (patch.channelId && patch.channelId !== target.channelId) target.threadId = null;
    Object.assign(target, patch);
    if (patch.message) {
      target.revisionId = 'alert_rev_' + crypto.randomUUID();
      target.latestPublishedVersion = ++target.pinnedVersion;
    }
    if (patch.revisionId) {
      const tpl = embeds.templates.find((t) => t.id === target.templateId);
      const rev = tpl?.revisions.find((r) => r.id === patch.revisionId);
      if (rev) {
        target.pinnedVersion = rev.version;
        target.latestPublishedVersion = tpl?.publishedVersion ?? rev.version;
      }
    }
    target.updatedAt = new Date().toISOString();
    return { rule: deepClone(target), rules: deepClone(social.rules) };
  }

  async deleteSocialRule(
    guildId: string,
    ruleId: string,
  ): Promise<{ ok: boolean; rules: SocialAlertRuleRecord[] }> {
    this.assertGuildAllowed(guildId);
    const social = this.socialByGuild[guildId];
    if (!social) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    social.rules = social.rules.filter((r) => r.id !== ruleId);
    return { ok: true, rules: deepClone(social.rules) };
  }

  private readonly fixtureUploadByDelivery = new Map<string, string>();

  async getYouTubeUploads(guildId: string, ruleId: string): Promise<YouTubeUploadList> {
    this.assertGuildAllowed(guildId);
    const rule = this.socialByGuild[guildId]?.rules.find((r) => r.id === ruleId && r.provider === 'youtube');
    if (!rule) throw new AdapterError(404, 'UNKNOWN', 'YouTube alert rule not found.');
    const videos = ['Behind the scenes', 'Last week’s highlight'].map((title, index) => ({
      id: 'fixturevid' + index, title, authorName: rule.source.displayName,
      url: 'https://www.youtube.com/watch?v=fixturevid' + index, thumbnailUrl: index === 0 ? 'https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg' : '',
      publishedAt: new Date(Date.now() - (index + 1) * 86_400_000).toISOString(),
      alreadyPosted: this.socialByGuild[guildId].deliveries.some((item) =>
        item.ruleId === ruleId && item.discordMessageId && !item.isTest && !item.messageRemoved &&
        this.fixtureUploadByDelivery.get(item.id) === 'fixturevid' + index),
    }));
    return { videos, channelId: rule.channelId, channelName: rule.channelName, roleCount: rule.allowRoleMentions.length };
  }

  async getSocialDeliveries(guildId: string, requestedPage: number, provider?: SocialProviderId, includeRemoved = false): Promise<SocialDeliveryPage> {
    this.assertGuildAllowed(guildId);
    const records = (this.socialByGuild[guildId]?.deliveries ?? []).filter((item) =>
      (!provider || item.provider === provider) && (includeRemoved || !item.messageRemoved));
    const pageSize = 5;
    const page = Math.max(1, Math.min(requestedPage, Math.ceil(records.length / pageSize)));
    return { page, pageSize, total: records.length, deliveries: deepClone(records.slice((page - 1) * pageSize, page * pageSize)) };
  }

  async removeSocialDeliveryMessages(guildId: string, ids: string[]): Promise<SocialDeliveryRemoveResult> {
    this.assertGuildAllowed(guildId);
    const result: SocialDeliveryRemoveResult = { removedIds: [], failed: [] };
    for (const id of new Set(ids)) {
      try {
        await this.deleteSocialDeliveryMessage(guildId, id);
        result.removedIds.push(id);
      } catch {
        result.failed.push({ id, message: 'Social alert message not found.' });
      }
    }
    return result;
  }

  private saveFixtureMessageSnapshot(delivery: SocialAlertDeliveryRecord, rule: SocialAlertRuleRecord) {
    delivery.canEdit = true;
    this.fixtureMessageSnapshots.set(delivery.id, {
      deliveryId: delivery.id,
      message: deepClone(rule.message ?? socialMessagePreset(rule.provider)),
      provider: delivery.provider,
      eventTitle: delivery.eventTitle,
      channelName: rule.channelName,
      senderName: rule.senderNameOverride ?? 'Intendant',
      senderAvatarUrl: rule.senderAvatarOverride ?? null,
      previewVariables: { ...socialAlertPreviewVars(rule.provider),
        'author.name': rule.source.displayName, 'event.title': delivery.eventTitle },
    });
  }

  async getSocialDeliveryMessage(guildId: string, deliveryId: string): Promise<SocialDeliveryMessageDetails> {
    this.assertGuildAllowed(guildId);
    const delivery = this.socialByGuild[guildId]?.deliveries.find((item) => item.id === deliveryId);
    const snapshot = this.fixtureMessageSnapshots.get(deliveryId);
    if (!delivery?.canEdit || delivery.messageRemoved || !snapshot) {
      throw new AdapterError(404, 'UNKNOWN', 'This Discord message is no longer editable.');
    }
    return deepClone(snapshot);
  }

  async refreshSocialDeliveryMessage(guildId: string, deliveryId: string): Promise<SocialDeliveryRefreshResult> {
    const details = await this.getSocialDeliveryMessage(guildId, deliveryId);
    const result = await this.updateSocialDeliveryMessage(guildId, deliveryId, details.message);
    return { updatedAt: result.updatedAt! };
  }

  async updateSocialDeliveryMessage(guildId: string, deliveryId: string, message: SocialAlertMessage): Promise<SocialDeliveryMessageDetails> {
    const snapshot = await this.getSocialDeliveryMessage(guildId, deliveryId);
    const normalized = readSocialAlertMessage(message);
    if (!normalized) throw new AdapterError(400, 'UNKNOWN', 'Enter a heading and valid message settings.');
    const delivery = this.socialByGuild[guildId].deliveries.find((item) => item.id === deliveryId)!;
    if (delivery.messageRemoved) throw new AdapterError(404, 'UNKNOWN', 'This Discord message is no longer editable.');
    const result = { ...snapshot, message: normalized, updatedAt: new Date().toISOString() };
    this.fixtureMessageSnapshots.set(deliveryId, result);
    delivery.status = 'edited';
    delivery.updatedAt = result.updatedAt;
    return deepClone(result);
  }

  async deleteSocialDeliveryMessage(guildId: string, deliveryId: string): Promise<{ ok: boolean; deliveries: SocialAlertDeliveryRecord[] }> {
    this.assertGuildAllowed(guildId);
    const social = this.socialByGuild[guildId];
    const delivery = social?.deliveries.find((item) => item.id === deliveryId && item.discordMessageId);
    if (!delivery) throw new AdapterError(404, 'UNKNOWN', 'Social alert message not found.');
    delivery.messageRemoved = true;
    return { ok: true, deliveries: deepClone(social.deliveries) };
  }

  private readonly fixtureResendAttempts = new Set<string>();

  async sendYouTubeUpload(guildId: string, ruleId: string, input: YouTubeUploadSendInput): Promise<YouTubeUploadSendResult> {
    const list = await this.getYouTubeUploads(guildId, ruleId);
    const video = list.videos.find((option) => option.id === input.videoId);
    if (!video || input.expectedChannelId !== list.channelId) throw new AdapterError(409, 'UNKNOWN', 'Video or channel changed.');
    const attemptKey = [guildId, ruleId, video.id, input.resendId].join(':');
    if (input.mode === 'post' && video.alreadyPosted && (!input.resendId || this.fixtureResendAttempts.has(attemptKey))) {
      const social = this.socialByGuild[guildId];
      return { ok: true, alreadyPosted: true, rules: deepClone(social.rules), deliveries: deepClone(social.deliveries) };
    }
    const social = this.socialByGuild[guildId];
    const previous = input.replacePrevious ? social.deliveries.find((item) =>
      item.ruleId === ruleId && item.eventTitle === video.title && item.isTest === (input.mode === 'test') &&
      item.discordMessageId && !item.messageRemoved) : undefined;
    const result = await this.testSocialRule(guildId, ruleId);
    if (social.deliveries[0]) {
      social.deliveries[0].eventTitle = video.title;
      social.deliveries[0].isTest = input.mode === 'test';
      this.fixtureUploadByDelivery.set(social.deliveries[0].id, video.id);
      const snapshot = this.fixtureMessageSnapshots.get(social.deliveries[0].id);
      if (snapshot) {
        snapshot.eventTitle = video.title;
        snapshot.previewVariables = { ...snapshot.previewVariables, 'event.title': video.title,
          'event.url': video.url, 'media.thumbnail_url': video.thumbnailUrl };
      }
    }
    if (result.ok && input.mode === 'post' && input.resendId) this.fixtureResendAttempts.add(attemptKey);
    if (result.ok && previous) previous.messageRemoved = true;
    return { ...result, cleanupNotice: result.ok && previous ? 'Previous message removed.' : undefined, rules: deepClone(social.rules), deliveries: deepClone(social.deliveries) };
  }

  async testSocialRule(
    guildId: string,
    ruleId: string,
  ): Promise<{ ok: boolean; rules: SocialAlertRuleRecord[]; deliveries: SocialAlertDeliveryRecord[] }> {
    this.assertGuildAllowed(guildId);
    const social = this.socialByGuild[guildId];
    if (!social) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const rule = social.rules.find((r) => r.id === ruleId);
    if (!rule) throw new AdapterError(404, 'UNKNOWN', 'Rule not found.');
    const nowIso = new Date().toISOString();
    const delivery: SocialAlertDeliveryRecord = {
      id: `sdel_test_${Date.now()}`,
      guildId,
      ruleId: rule.id,
      ruleName: rule.name,
      provider: rule.provider,
      providerEventId: `sim_test_${Date.now()}`,
      eventTitle: `Test alert for ${rule.source.displayName}`,
      isTest: true,
      publicationId: null,
      status: rule.enabled ? 'sent' : 'paused',
      discordMessageId: rule.enabled ? `88900${Date.now()}` : null,
      errorMessage: rule.enabled ? null : 'Rule is currently paused; test event recorded as paused.',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    rule.lastReceivedAt = nowIso;
    if (rule.enabled) rule.lastDeliveredAt = nowIso;
    if (delivery.discordMessageId) this.saveFixtureMessageSnapshot(delivery, rule);
    social.deliveries.unshift(delivery);
    return {
      ok: rule.enabled,
      rules: deepClone(social.rules),
      deliveries: deepClone(social.deliveries),
    };
  }

  async checkSocialRuleNow(
    guildId: string,
    ruleId: string,
  ): Promise<{ ok: boolean; message: string; rules: SocialAlertRuleRecord[]; deliveries: SocialAlertDeliveryRecord[] }> {
    this.assertGuildAllowed(guildId);
    const social = this.socialByGuild[guildId];
    if (!social) throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    const rule = social.rules.find((r) => r.id === ruleId);
    if (!rule) throw new AdapterError(404, 'UNKNOWN', 'Rule not found.');
    const nowIso = new Date().toISOString();
    rule.source.lastCheckedAt = nowIso;
    return {
      ok: true,
      message: `Checked ${rule.source.displayName} feed in fixture mode; no unseen items since last check.`,
      rules: deepClone(social.rules),
      deliveries: deepClone(social.deliveries),
    };
  }

  async signOut(): Promise<void> {
    // Non-operational in fixture preview
  }
}
