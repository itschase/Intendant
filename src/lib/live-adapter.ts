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
import { AdapterError, type ApiErrorCode, type IntendantAdapter } from './data-adapter';
import { sanitizeAppReturnPath } from './routing';

async function parseError(response: Response): Promise<AdapterError> {
  try {
    const payload = (await response.json()) as { error?: string; code?: string };
    const code = (payload.code as ApiErrorCode) ?? 'UNKNOWN';
    return new AdapterError(
      response.status,
      code,
      payload.error ?? `Request failed with HTTP ${response.status}`,
    );
  } catch {
    return new AdapterError(
      response.status,
      'UNKNOWN',
      `Request failed with HTTP ${response.status}`,
    );
  }
}

export class LiveWorkerAdapter implements IntendantAdapter {
  readonly mode = 'live' as const;
  readonly signInUrl = '/api/auth/login';
  private csrfToken: string | null = null;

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
    const resp = await fetch('/api/guilds' + query, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw await parseError(resp);
    }
    const data = (await resp.json()) as { guilds: GuildSummary[] };
    return data.guilds;
  }

  async getGuildDetail(guildId: string): Promise<GuildDetail> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as GuildDetail;
  }

  async getGuildRoles(guildId: string): Promise<GuildRolesResponse> {
    const resp = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/roles`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as GuildRolesResponse;
  }

  async refreshDiagnostics(guildId: string): Promise<GuildDetail> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/diagnostics/refresh`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'X-CSRF-Token': this.csrfToken ?? '',
        },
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
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-Token': this.csrfToken ?? '',
      },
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
        headers: {
          Accept: 'application/json',
          'X-CSRF-Token': this.csrfToken ?? '',
        },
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
        headers: {
          Accept: 'application/json',
          'X-CSRF-Token': this.csrfToken ?? '',
        },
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
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-Token': this.csrfToken ?? '',
        },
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
        headers: {
          Accept: 'application/json',
          'X-CSRF-Token': this.csrfToken ?? '',
        },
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
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-Token': this.csrfToken ?? '',
      },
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
        // Fall through to parseError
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
    patch: Partial<GuildAppearanceSettings> & { botNickname?: string | null },
  ): Promise<GuildAppearanceResponse> {
    const resp = await fetch(
      `/api/guilds/${encodeURIComponent(guildId)}/appearance`,
      {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-Token': this.csrfToken ?? '',
        },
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
        headers: {
          Accept: 'application/json',
          'X-CSRF-Token': this.csrfToken ?? '',
        },
      },
    );
    if (!resp.ok) {
      throw await parseError(resp);
    }
    return (await resp.json()) as GuildAppearanceResponse;
  }

  async signOut(): Promise<void> {
    const resp = await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-CSRF-Token': this.csrfToken ?? '',
      },
    });
    if (!resp.ok) {
      throw await parseError(resp);
    }
    this.csrfToken = null;
  }
}
