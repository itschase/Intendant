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
  approximateMembers: number;
}

export interface StatsCounterBinding {
  channelId: string;
  template: string;
  expectedName: string;
  nextAttemptAt: number;
  outcome: 'ready' | 'pending' | 'uncertain';
}
