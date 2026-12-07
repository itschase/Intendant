import type {
  CreateModerationCaseInput,
  ModerationAction,
  ModerationCaseRecord,
  ModerationSettings,
  ModerationWorkspaceResponse,
  UpdateModerationSettingsInput,
} from '../../shared/moderation';
import { parseError, readGuildWithRetry } from './guild-read-retry';

export interface ModerationClient {
  read(
    guildId: string,
    filters?: { action?: ModerationAction; targetUserId?: string; q?: string },
  ): Promise<ModerationWorkspaceResponse>;
  createCase(
    guildId: string,
    input: CreateModerationCaseInput,
  ): Promise<{
    caseRecord: ModerationCaseRecord;
    escalatedCase: ModerationCaseRecord | null;
    activeWarningsByUser: Record<string, number>;
  }>;
  revokeCase(
    guildId: string,
    caseId: string,
    reason?: string,
  ): Promise<{
    revokedCase: ModerationCaseRecord | null;
    followUpCase: ModerationCaseRecord | null;
    activeWarningsByUser: Record<string, number>;
  }>;
  updateSettings(
    guildId: string,
    patch: UpdateModerationSettingsInput,
  ): Promise<{ settings: ModerationSettings }>;
}

export function createModerationClient(csrfToken: () => string | null): ModerationClient {
  const base = (guildId: string) => `/api/guilds/${encodeURIComponent(guildId)}/moderation`;

  async function mutate<T>(path: string, method: 'POST' | 'PATCH', body: unknown): Promise<T> {
    const init = {
      method,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken() ?? '',
      },
      body: JSON.stringify(body),
    } as const;
    const response = await fetch(path, init);
    if (!response.ok) throw await parseError(response);
    return response.json() as Promise<T>;
  }

  return {
    read(guildId, filters) {
      const params = new URLSearchParams();
      if (filters?.action) params.set('action', filters.action);
      if (filters?.targetUserId) params.set('target', filters.targetUserId);
      if (filters?.q?.trim()) params.set('q', filters.q.trim().slice(0, 64));
      const qs = params.toString();
      return readGuildWithRetry(
        qs ? `${base(guildId)}?${qs}` : base(guildId),
        (response) => response.json() as Promise<ModerationWorkspaceResponse>,
      );
    },
    createCase(guildId, input) {
      return mutate(`${base(guildId)}/cases`, 'POST', input);
    },
    revokeCase(guildId, caseId, reason) {
      return mutate(`${base(guildId)}/cases/${encodeURIComponent(caseId)}/revoke`, 'POST', {
        reason,
      });
    },
    updateSettings(guildId, patch) {
      return mutate(`${base(guildId)}/settings`, 'PATCH', patch);
    },
  };
}
