import type {
  GuildDetail,
  GuildRolesResponse,
  GuildSummary,
  InstallUrlsResponse,
  SessionResponse,
} from '../../shared/types';
import { AdapterError, type ApiErrorCode, type IntendantAdapter } from './data-adapter';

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
