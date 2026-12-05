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
import { AdapterError, type IntendantAdapter } from '@/lib/data-adapter';
import {
  evaluateFixtureMemberAccess,
  FIXTURE_APPEARANCE,
  FIXTURE_DISCORD_AUDIT_LOGS,
  FIXTURE_GUILD_DETAILS,
  FIXTURE_GUILD_ROLES,
  FIXTURE_GUILDS,
  FIXTURE_MEMBERS,
  FIXTURE_NOTIFICATIONS,
  FIXTURE_PERSONAS,
  generateLargeFixtureRoles,
  type FixturePersonaId,
  type FixtureReviewState,
} from './fixture-data';

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class FixturePreviewAdapter implements IntendantAdapter {
  readonly mode = 'fixture' as const;
  readonly signInUrl = null;
  private personaId: FixturePersonaId;
  private reviewState: FixtureReviewState;
  private detailsByGuild: Record<string, GuildDetail>;
  private notificationsByGuild: Record<string, NotificationsWorkspaceResponse>;
  private appearanceByGuild: Record<string, GuildAppearanceResponse>;

  constructor(
    personaId: FixturePersonaId = 'dual_operator',
    reviewState: FixtureReviewState = 'normal',
  ) {
    this.personaId = personaId;
    this.reviewState = reviewState;
    this.detailsByGuild = deepClone(FIXTURE_GUILD_DETAILS);
    this.notificationsByGuild = deepClone(FIXTURE_NOTIFICATIONS);
    this.appearanceByGuild = deepClone(FIXTURE_APPEARANCE);
  }

  buildSignInUrl(): string | null {
    return null;
  }

  private assertGuildAllowed(guildId: string): void {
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

  async getSession(): Promise<SessionResponse> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    const persona = FIXTURE_PERSONAS[this.personaId];
    return {
      authenticated: true,
      configured: false,
      user: persona.user,
      csrfToken: null,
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
    const unreadNotificationCount = notifWorkspace ? notifWorkspace.unreadCount : (detail.unreadNotificationCount ?? 0);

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

  async getGuildAppearance(guildId: string): Promise<GuildAppearanceResponse> {
    this.assertGuildAllowed(guildId);
    const app = this.appearanceByGuild[guildId];
    if (!app) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }
    return deepClone(app);
  }

  async updateGuildAppearance(
    guildId: string,
    patch: Partial<GuildAppearanceSettings> & { botNickname?: string | null },
  ): Promise<GuildAppearanceResponse> {
    this.assertGuildAllowed(guildId);
    const current = this.appearanceByGuild[guildId];
    if (!current) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'botNickname')) {
      if (!current.botNickname.editable) {
        throw new AdapterError(
          409,
          'BOT_ADMINISTRATOR_REQUIRED',
          'Discord must verify Administrator before Intendant can change its server nickname.',
        );
      }
      current.botNickname.current = patch.botNickname ? patch.botNickname.trim().slice(0, 32) : null;
    }

    if (patch.customBackgroundUrl) {
      if (!patch.customBackgroundUrl.startsWith('https://') || /\.svg(?:$|\?)/i.test(patch.customBackgroundUrl)) {
        throw new AdapterError(
          400,
          'INVALID_ASSET_URL',
          'Custom background URL must be a safe HTTPS image URL (SVG and non-HTTPS URLs are blocked).',
        );
      }
    }

    const { botNickname: _ignoredNick, ...stylePatch } = patch;
    void _ignoredNick;
    current.settings = {
      ...current.settings,
      ...stylePatch,
      guildId,
      version: current.settings.version + 1,
      updatedAt: new Date().toISOString(),
    };
    return deepClone(current);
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
    return deepClone(current);
  }

  async signOut(): Promise<void> {
    // Non-operational in fixture preview
  }
}
