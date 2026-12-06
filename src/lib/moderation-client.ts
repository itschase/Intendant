import {
  defaultModerationSettings,
  formatModerationDuration,
  isModerationAction,
  isValidTimeoutMinutes,
  isValidWarnThreshold,
  normalizeModerationReason,
  type CreateModerationCaseInput,
  type ModerationAction,
  type ModerationCaseRecord,
  type ModerationSettings,
  type ModerationWorkspaceResponse,
  type UpdateModerationSettingsInput,
} from '../../shared/moderation';
import { FIXTURE_GUILD_DETAILS, FIXTURE_MEMBERS } from '../fixture/fixture-data';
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
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken() ?? '',
      },
      body: JSON.stringify(body),
    });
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

/** In-memory preview client for fixture mode only. Never hits live Discord or D1. */
export function createFixtureModerationClient(): ModerationClient {
  const settingsByGuild = new Map<string, ModerationSettings>();
  const casesByGuild = new Map<string, ModerationCaseRecord[]>();

  const ensureSeeded = (guildId: string) => {
    if (!settingsByGuild.has(guildId)) {
      settingsByGuild.set(guildId, {
        ...defaultModerationSettings,
        logChannelId: '300000000000000003',
        logChannelName: 'mod-log',
        warnAutoTimeoutThreshold: 3,
        warnAutoTimeoutMinutes: 60,
        updatedAt: '2026-12-01T10:00:00.000Z',
      });
    }
    if (!casesByGuild.has(guildId)) {
      const members = FIXTURE_MEMBERS[guildId]?.members ?? [];
      const firstMember = members.find((m) => !m.isBot) ?? members[0];
      const seeded: ModerationCaseRecord[] = firstMember
        ? [
            {
              id: `fixture_mcase_${guildId}_1`,
              guildId,
              caseNumber: 1,
              action: 'warn',
              targetUserId: firstMember.userId,
              targetUsername: firstMember.displayName,
              actorUserId: '999000000000000001',
              actorLabel: 'Fixture Moderator',
              reason: 'Example fixture warning: off-topic spam in #general',
              durationMinutes: null,
              expiresAt: null,
              active: true,
              dmStatus: 'sent',
              logMessageId: '910000000000000001',
              parentCaseId: null,
              revokedAt: null,
              revokedByUserId: null,
              revokedByLabel: null,
              revokeReason: null,
              createdAt: '2026-12-05T15:30:00.000Z',
            },
          ]
        : [];
      casesByGuild.set(guildId, seeded);
    }
  };

  const countWarnings = (guildId: string): Record<string, number> => {
    const counts: Record<string, number> = {};
    for (const c of casesByGuild.get(guildId) ?? []) {
      if (c.action === 'warn' && c.active) {
        counts[c.targetUserId] = (counts[c.targetUserId] ?? 0) + 1;
      }
    }
    return counts;
  };

  return {
    async read(guildId, filters) {
      ensureSeeded(guildId);
      const detail = FIXTURE_GUILD_DETAILS[guildId];
      const guildName = detail?.guild.name ?? 'Fixture Server';
      const botReady =
        detail?.botAccess.installationStatus === 'installed' &&
        detail?.botAccess.hasAdministratorGrant === true;
      const botStatusReason = botReady
        ? 'Fixture simulation ready for moderation actions.'
        : 'Bot installation or Administrator simulation is degraded in this fixture state.';
      const rawCases = [...(casesByGuild.get(guildId) ?? [])].sort(
        (a, b) => b.caseNumber - a.caseNumber,
      );
      const q = filters?.q?.trim().toLowerCase() ?? '';
      const filtered = rawCases.filter((c) => {
        if (filters?.action && c.action !== filters.action) return false;
        if (filters?.targetUserId && c.targetUserId !== filters.targetUserId) return false;
        if (q) {
          const hit =
            c.targetUsername.toLowerCase().includes(q) ||
            c.targetUserId.includes(q) ||
            c.reason.toLowerCase().includes(q) ||
            String(c.caseNumber) === q.replace(/^#/, '');
          if (!hit) return false;
        }
        return true;
      });
      const memberRows = (FIXTURE_MEMBERS[guildId]?.members ?? []).map((m) => ({
        userId: m.userId,
        username: m.username,
        displayName: m.displayName,
        isBot: m.isBot,
        highestRoleName: m.highestRoleName,
        communicationDisabledUntil: m.communicationDisabledUntil,
      }));
      return {
        guildId,
        guildName,
        botReady,
        botStatusReason,
        settings: settingsByGuild.get(guildId)!,
        cases: filtered,
        activeWarningsByUser: countWarnings(guildId),
        availableChannels: [
          { id: '300000000000000003', name: 'mod-log', type: 0 },
          { id: '300000000000000004', name: 'staff-updates', type: 0 },
        ],
        members: memberRows,
      };
    },
    async createCase(guildId, input) {
      ensureSeeded(guildId);
      if (!isModerationAction(input.action)) throw new Error('Choose a valid moderation action.');
      const reason = normalizeModerationReason(input.reason);
      if (!reason) throw new Error('Provide a moderation reason (3–400 characters).');
      if (input.action === 'timeout' && !isValidTimeoutMinutes(input.durationMinutes)) {
        throw new Error('Choose a valid timeout duration.');
      }
      const list = casesByGuild.get(guildId)!;
      const nextNum = (list.reduce((m, c) => Math.max(m, c.caseNumber), 0) || 0) + 1;
      const member = FIXTURE_MEMBERS[guildId]?.members.find((m) => m.userId === input.targetUserId);
      const settings = settingsByGuild.get(guildId)!;
      const nowIso = new Date().toISOString();
      const record: ModerationCaseRecord = {
        id: `fixture_mcase_${guildId}_${nextNum}`,
        guildId,
        caseNumber: nextNum,
        action: input.action,
        targetUserId: input.targetUserId,
        targetUsername: member?.displayName ?? input.targetUsername ?? `Member ${input.targetUserId}`,
        actorUserId: '999000000000000001',
        actorLabel: 'Fixture Moderator',
        reason,
        durationMinutes: input.action === 'timeout' ? (input.durationMinutes ?? 60) : null,
        expiresAt:
          input.action === 'timeout'
            ? new Date(Date.now() + (input.durationMinutes ?? 60) * 60_000).toISOString()
            : null,
        active: input.action === 'warn' || input.action === 'timeout' || input.action === 'ban',
        dmStatus:
          (input.action === 'warn' && settings.dmOnWarn) ||
          (input.action === 'timeout' && settings.dmOnTimeout) ||
          (input.action === 'kick' && settings.dmOnKick) ||
          (input.action === 'ban' && settings.dmOnBan)
            ? 'sent'
            : 'not_requested',
        logMessageId: settings.logChannelId ? `fixture_log_${nextNum}` : null,
        parentCaseId: null,
        revokedAt: null,
        revokedByUserId: null,
        revokedByLabel: null,
        revokeReason: null,
        createdAt: nowIso,
      };
      list.push(record);

      let escalatedCase: ModerationCaseRecord | null = null;
      const warnings = countWarnings(guildId)[input.targetUserId] ?? 0;
      if (
        input.action === 'warn' &&
        settings.warnAutoTimeoutThreshold > 0 &&
        warnings >= settings.warnAutoTimeoutThreshold
      ) {
        const autoNum = nextNum + 1;
        escalatedCase = {
          id: `fixture_mcase_${guildId}_${autoNum}`,
          guildId,
          caseNumber: autoNum,
          action: 'timeout',
          targetUserId: input.targetUserId,
          targetUsername: record.targetUsername,
          actorUserId: '999000000000000001',
          actorLabel: 'Fixture Moderator (auto)',
          reason: `Automatic ${formatModerationDuration(settings.warnAutoTimeoutMinutes)} timeout after reaching ${warnings} active warnings (Case #${nextNum}).`,
          durationMinutes: settings.warnAutoTimeoutMinutes,
          expiresAt: new Date(Date.now() + settings.warnAutoTimeoutMinutes * 60_000).toISOString(),
          active: true,
          dmStatus: settings.dmOnTimeout ? 'sent' : 'not_requested',
          logMessageId: settings.logChannelId ? `fixture_log_${autoNum}` : null,
          parentCaseId: record.id,
          revokedAt: null,
          revokedByUserId: null,
          revokedByLabel: null,
          revokeReason: null,
          createdAt: nowIso,
        };
        list.push(escalatedCase);
      }

      return {
        caseRecord: record,
        escalatedCase,
        activeWarningsByUser: countWarnings(guildId),
      };
    },
    async revokeCase(guildId, caseId, reason) {
      ensureSeeded(guildId);
      const list = casesByGuild.get(guildId)!;
      const target = list.find((c) => c.id === caseId);
      if (!target || !target.active) throw new Error('Case is not active.');
      target.active = false;
      target.revokedAt = new Date().toISOString();
      target.revokedByUserId = '999000000000000001';
      target.revokedByLabel = 'Fixture Moderator';
      target.revokeReason = normalizeModerationReason(reason) ?? `Resolved Case #${target.caseNumber}`;

      let followUpCase: ModerationCaseRecord | null = null;
      if (target.action === 'timeout' || target.action === 'ban') {
        const nextNum = (list.reduce((m, c) => Math.max(m, c.caseNumber), 0) || 0) + 1;
        followUpCase = {
          id: `fixture_mcase_${guildId}_${nextNum}`,
          guildId,
          caseNumber: nextNum,
          action: target.action === 'timeout' ? 'untimeout' : 'unban',
          targetUserId: target.targetUserId,
          targetUsername: target.targetUsername,
          actorUserId: '999000000000000001',
          actorLabel: 'Fixture Moderator',
          reason: target.revokeReason,
          durationMinutes: null,
          expiresAt: null,
          active: false,
          dmStatus: 'not_requested',
          logMessageId: null,
          parentCaseId: target.id,
          revokedAt: null,
          revokedByUserId: null,
          revokedByLabel: null,
          revokeReason: null,
          createdAt: new Date().toISOString(),
        };
        list.push(followUpCase);
      }

      return {
        revokedCase: { ...target },
        followUpCase,
        activeWarningsByUser: countWarnings(guildId),
      };
    },
    async updateSettings(guildId, patch) {
      ensureSeeded(guildId);
      const current = settingsByGuild.get(guildId)!;
      if (
        patch.warnAutoTimeoutThreshold !== undefined &&
        !isValidWarnThreshold(patch.warnAutoTimeoutThreshold)
      ) {
        throw new Error('Threshold must be between 0 and 20.');
      }
      if (
        patch.warnAutoTimeoutMinutes !== undefined &&
        !isValidTimeoutMinutes(patch.warnAutoTimeoutMinutes)
      ) {
        throw new Error('Duration must be between 1 minute and 28 days.');
      }
      const next: ModerationSettings = {
        ...current,
        ...patch,
        logChannelName:
          patch.logChannelId === null
            ? null
            : patch.logChannelId === '300000000000000003'
              ? 'mod-log'
              : patch.logChannelId === '300000000000000004'
                ? 'staff-updates'
                : current.logChannelName,
        updatedAt: new Date().toISOString(),
      };
      settingsByGuild.set(guildId, next);
      return { settings: next };
    },
  };
}
