import type { StatsMinuteEnvelope } from './community-stats';
import { statsMessageChannel, statsMinuteEnvelope } from './stats-observation';

const minuteMs = 60_000;
const bucket = (now: number) => Math.floor(now / minuteMs) * minuteMs;
type Totals = Map<string, number>;
type Window = { minute: number; total: number; channels: Totals | null };
type Guild = { activeFrom: number; window?: Window };

export function createGatewayMessageMinutes(allowed: ReadonlySet<string>) {
  const guilds = new Map<string, Guild>();
  let last = 0;
  let currentMinute = -1;

  // Emit only after observing a whole minute on one uninterrupted connection.
  // A fresh guild observation never marks the current partial minute as covered.
  function advance(now: number) {
    if (now < last || now - last >= minuteMs * 2) {
      currentMinute = -1;
      guilds.clear(); // Clock rollback or a process pause; coverage is unknown.
    }
    last = now;
    const minute = bucket(now);
    if (minute === currentMinute) return [];
    currentMinute = minute;
    const result: StatsMinuteEnvelope[] = [];
    for (const [guildId, state] of guilds) {
      if (state.activeFrom > minute) continue;
      const previous = minute - minuteMs;
      const window = state.window;
      // If input had to advance the collector before the timer ran, boundary
      // delivery is handled by the same advance call, not by a second counter.
      if (window?.minute === minute) continue;
      if (state.activeFrom <= previous && window?.minute === previous && window.channels) {
        const envelope = statsMinuteEnvelope(guildId, 'messages', previous,
          [...window.channels].map(([channelId, total]) => ({ channelId, total })));
        if (envelope) result.push(envelope);
      }
      state.window = { minute, total: 0, channels: new Map() };
    }
    return result;
  }

  function observe(type: string, raw: unknown, now: number) {
    const completed = advance(now);
    if (!raw || typeof raw !== 'object') return completed;
    const data = raw as { id?: unknown; guild_id?: unknown; channel_id?: unknown; unavailable?: boolean;
      author?: { bot?: boolean }; webhook_id?: unknown };
    const guildId = type === 'GUILD_CREATE' || type === 'GUILD_DELETE' ? data.id : data.guild_id;
    if (typeof guildId !== 'string' || !allowed.has(guildId)) return completed;
    if (type === 'GUILD_DELETE' || (type === 'GUILD_CREATE' && data.unavailable === true)) {
      guilds.delete(guildId);
      return completed;
    }
    if (type !== 'MESSAGE_CREATE' && type !== 'GUILD_CREATE') return completed;
    let state = guilds.get(guildId);
    if (!state) {
      state = { activeFrom: bucket(now) + minuteMs };
      guilds.set(guildId, state);
      return completed;
    }
    const minute = bucket(now);
    if (minute < state.activeFrom) return completed;
    if (type !== 'MESSAGE_CREATE') return completed;
    const channelId = statsMessageChannel(data, guildId);
    if (!channelId) return completed;
    const window = state.window ??= { minute, total: 0, channels: new Map() };
    if (!window.channels) return completed;
    window.total += 1;
    if (window.total > 20_000 || (!window.channels.has(channelId) && window.channels.size >= 60)) {
      window.channels = null; // Lose coverage rather than silently report partial totals.
    } else {
      window.channels.set(channelId, (window.channels.get(channelId) ?? 0) + 1);
    }
    return completed;
  }

  return { observe, advance, disconnect: () => { guilds.clear(); last = 0; currentMinute = -1; } };
}
