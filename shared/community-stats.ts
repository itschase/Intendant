export const statsHourMs = 3_600_000;
export const statsDayMs = 24 * statsHourMs;
export const statsRetentionDays = 90;
export const statsModuleNames = ['membership', 'messages', 'voice'] as const;
export type StatsModule = typeof statsModuleNames[number];
export interface StatsMinuteEnvelope {
  version: 1;
  type: 'stats_minute';
  guildId: string;
  kind: 'messages' | 'voice';
  minute: number;
  channels: Array<{ channelId: string; total: number }>;
}

export interface ActivityBucket {
  bucket_start: number;
  covered_minutes: number;
  total: number;
}

export interface CommunityStatsResponse {
  from: number;
  until: number;
  collectingSince: number | null;
  lastMembershipObservation: number | null;
  intakeEnabled: boolean;
  buckets: Array<{ bucket_start: number; joins: number; leaves: number }>;
  activity: {
    messages: ActivityBucket[];
    voice: ActivityBucket[];
    messagesSince: number | null;
    voiceSince: number | null;
    excludedChannels: string[];
    lastReceivedAt: number | null;
  };
}

export interface CounterPreview {
  channelId: string;
  currentName: string;
  proposedName: string;
  approximateMembers: number | null;
}

export interface StatsCounterBinding {
  channelId: string;
  template: string;
  expectedName: string;
  nextAttemptAt: number;
  outcome: 'ready' | 'pending' | 'uncertain';
  refreshDueAt?: number | null;
  refreshIntervalMinutes?: number | null;
  refreshError?: string | null;
  refreshAvailable?: boolean;
}

export const counterIntervalMin = 15;
export const counterIntervalMax = 1440;

export const statsCounterTokens = ['{count}', '{online}', '{boosts}'] as const;
export const statsCounterTemplateMax = 160;
export type StatsCounterToken = typeof statsCounterTokens[number];
const counterTokenPattern = /\{(?:count|online|boosts)\}/g;

export function isCounterNameTemplate(template: string): boolean {
  const remainder = template.replace(counterTokenPattern, '');
  return template.length <= statsCounterTemplateMax && remainder !== template &&
    !/[{}\p{C}]/u.test(remainder);
}

export function renderCounterName(template: string, values: Partial<Record<StatsCounterToken, unknown>>) {
  let missing = false;
  const name = template.replace(counterTokenPattern, token => {
    const count = values[token as StatsCounterToken];
    if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) return String(count);
    missing = true;
    return '';
  }).trim();
  return missing ? null : name;
}
