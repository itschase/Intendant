import type { SocialAlertMessage, SocialDeliveryMessageDetails, SocialDeliveryPage, SocialDeliveryRefreshResult, SocialDeliveryRemoveResult, YouTubeUploadList, YouTubeUploadSendInput, YouTubeUploadSendResult } from '../../shared/types';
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
import type { IntendantAdapter } from './data-adapter';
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

  async getSession(): Promise<SessionResponse> {
    const resp = await fetch('/api/auth/session', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw await parseError(resp);
    }
    const data = (await resp.json()) as SessionResponse;
    this.csrfToken = data.csrfToken;
    return data;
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
    input: {
      templateId: string;
      revisionId?: string | null;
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
    },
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

  async signOut(): Promise<void> {
    const resp = await fetch('/api/auth/logout', {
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
