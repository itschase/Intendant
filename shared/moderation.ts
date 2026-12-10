export type ModerationAction =
  | 'warn'
  | 'timeout'
  | 'untimeout'
  | 'kick'
  | 'ban'
  | 'unban';

export type ModerationDmStatus =
  | 'not_requested'
  | 'sent'
  | 'dm_closed'
  | 'failed';

export interface ModerationSettings {
  logChannelId: string | null;
  logChannelName: string | null;
  dmOnWarn: boolean;
  dmOnTimeout: boolean;
  dmOnKick: boolean;
  dmOnBan: boolean;
  warnAutoTimeoutThreshold: number;
  warnAutoTimeoutMinutes: number;
  updatedAt: string | null;
}

export interface ModerationCaseRecord {
  id: string;
  guildId: string;
  caseNumber: number;
  action: ModerationAction;
  targetUserId: string;
  targetUsername: string;
  actorUserId: string;
  actorLabel: string;
  reason: string;
  durationMinutes: number | null;
  expiresAt: string | null;
  active: boolean;
  dmStatus: ModerationDmStatus;
  logMessageId: string | null;
  parentCaseId: string | null;
  revokedAt: string | null;
  revokedByUserId: string | null;
  revokedByLabel: string | null;
  revokeReason: string | null;
  createdAt: string;
}

export interface ModerationChannelOption {
  id: string;
  name: string;
  type: number;
  categoryName?: string | null;
}

export interface ModerationMemberOption {
  userId: string;
  username: string;
  displayName: string;
  isBot: boolean;
  highestRoleName: string | null;
  communicationDisabledUntil: string | null;
}

export interface ModerationWorkspaceResponse {
  guildId: string;
  guildName: string;
  botReady: boolean;
  botStatusReason: string;
  settings: ModerationSettings;
  cases: ModerationCaseRecord[];
  activeWarningsByUser: Record<string, number>;
  availableChannels: ModerationChannelOption[];
  members: ModerationMemberOption[];
}

export interface CreateModerationCaseInput {
  action: ModerationAction;
  targetUserId: string;
  targetUsername?: string;
  reason: string;
  durationMinutes?: number;
  deleteMessageSeconds?: number;
}

export interface UpdateModerationSettingsInput {
  logChannelId?: string | null;
  dmOnWarn?: boolean;
  dmOnTimeout?: boolean;
  dmOnKick?: boolean;
  dmOnBan?: boolean;
  warnAutoTimeoutThreshold?: number;
  warnAutoTimeoutMinutes?: number;
}

export const MODERATION_ACTIONS: readonly ModerationAction[] = [
  'warn',
  'timeout',
  'untimeout',
  'kick',
  'ban',
  'unban',
] as const;

export const MAX_TIMEOUT_MINUTES = 40_320; // 28 days (Discord API maximum)
export const MAX_MODERATION_REASON_LENGTH = 400;
export const MIN_MODERATION_REASON_LENGTH = 3;

export function isModerationAction(value: unknown): value is ModerationAction {
  return typeof value === 'string' && MODERATION_ACTIONS.includes(value as ModerationAction);
}

export function normalizeModerationReason(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (trimmed.length < MIN_MODERATION_REASON_LENGTH || trimmed.length > MAX_MODERATION_REASON_LENGTH) {
    return null;
  }
  return trimmed;
}

export function isValidTimeoutMinutes(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_TIMEOUT_MINUTES
  );
}

export function isValidWarnThreshold(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 20;
}

export function formatModerationDuration(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return '';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return `${hours}h ${rem}m`;
}

export function moderationActionLabel(action: ModerationAction): string {
  switch (action) {
    case 'warn':
      return 'Warning';
    case 'timeout':
      return 'Timeout';
    case 'untimeout':
      return 'Timeout removed';
    case 'kick':
      return 'Kick';
    case 'ban':
      return 'Ban';
    case 'unban':
      return 'Unban';
  }
}

export function buildModerationDmNotice(params: {
  guildName: string;
  action: ModerationAction;
  reason: string;
  caseNumber: number;
  durationMinutes?: number | null;
}): string {
  const guildLabel = params.guildName.trim() || 'this server';
  const durationText =
    params.action === 'timeout' && params.durationMinutes
      ? ` for ${formatModerationDuration(params.durationMinutes)}`
      : '';
  const verb =
    params.action === 'warn'
      ? 'received a warning in'
      : params.action === 'timeout'
        ? `were timed out${durationText} in`
        : params.action === 'kick'
          ? 'were removed from'
          : params.action === 'ban'
            ? 'were banned from'
            : params.action === 'untimeout'
              ? 'had your timeout removed in'
              : 'were unbanned from';

  return `Case #${params.caseNumber}: You ${verb} **${guildLabel}**.\nReason: ${params.reason}`;
}

export const defaultModerationSettings: ModerationSettings = {
  logChannelId: null,
  logChannelName: null,
  dmOnWarn: true,
  dmOnTimeout: true,
  dmOnKick: false,
  dmOnBan: false,
  warnAutoTimeoutThreshold: 0,
  warnAutoTimeoutMinutes: 60,
  updatedAt: null,
};
