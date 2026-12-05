import type { StatsMinuteEnvelope } from './community-stats';

const minuteMs = 60_000;
const channelLimit = 60;
const snowflake = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);
type ChannelTotals = Array<{ channelId: string; total: number }>;
type VoiceChange = { memberId: string; channelId: string | null; observedAt: number };

/** The caller supplies a deduplicated Gateway dispatch. Nothing from message content is read or returned. */
export function statsMessageChannel(dispatch: { channel_id?: unknown; guild_id?: unknown;
  author?: { bot?: boolean }; webhook_id?: unknown }, guildId: string): string | null {
  return dispatch.guild_id === guildId && snowflake(dispatch.channel_id) && dispatch.author &&
    dispatch.author.bot !== true && !dispatch.webhook_id ? dispatch.channel_id : null;
}

/** The transport only emits a minute if it observed the whole interval, with a fresh
 * start snapshot after any unrecoverable Gateway gap. Member keys are transient. */
export function summarizeVoiceMinute(minute: number, complete: boolean,
  snapshot: ReadonlyMap<string, string>, changes: readonly VoiceChange[]): ChannelTotals | null {
  if (!complete || changes.length > 20_000 || snapshot.size > 100_000) return null;
  const end = minute + minuteMs;
  const open = new Map(Array.from(snapshot, ([memberId, channelId]) => [memberId, { channelId, since: minute }]));
  const totals = new Map<string, number>();
  const close = (memberId: string, at: number) => {
    const session = open.get(memberId);
    if (session && at > session.since) {
      totals.set(session.channelId, (totals.get(session.channelId) ?? 0) + at - session.since);
    }
    open.delete(memberId);
  };
  let previous = minute;
  for (const change of changes) {
    if (!Number.isSafeInteger(change.observedAt) || change.observedAt < previous || change.observedAt >= end) return null;
    close(change.memberId, change.observedAt);
    if (change.channelId) open.set(change.memberId, { channelId: change.channelId, since: change.observedAt });
    previous = change.observedAt;
  }
  for (const memberId of open.keys()) close(memberId, end);
  if (totals.size > channelLimit) return null;
  return [...totals].map(([channelId, total]) => ({ channelId, total }));
}

/** Count one normalized channel ID per eligible message from a finalized minute. */
export function summarizeMessageMinute(complete: boolean, channels: readonly string[]): ChannelTotals | null {
  if (!complete || channels.length > 20_000) return null;
  const totals = new Map<string, number>();
  for (const channelId of channels) totals.set(channelId, (totals.get(channelId) ?? 0) + 1);
  if (totals.size > channelLimit) return null;
  return [...totals].map(([channelId, total]) => ({ channelId, total }));
}

/** null means coverage or quota prevented observation; an empty array is an observed zero. */
export function statsMinuteEnvelope(guildId: string, kind: StatsMinuteEnvelope['kind'], minute: number,
  totals: ChannelTotals | null): StatsMinuteEnvelope | null {
  return totals === null ? null : { version: 1, type: 'stats_minute', guildId, kind, minute, channels: totals };
}
