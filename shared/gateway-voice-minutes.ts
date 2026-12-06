import type { StatsMinuteEnvelope } from './community-stats';
import { statsMinuteEnvelope, summarizeVoiceMinute } from './stats-observation';

const minuteMs = 60_000;
const maxParticipants = 10_000;
const maxChanges = 20_000;
const snowflake = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);
type State = { memberId: string; channelId: string | null };
type Change = State & { observedAt: number };
type Guild = { activeFrom: number; present: Map<string, string>; start: Map<string, string>; changes: Change[] | null };

function parseState(raw: unknown): State | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as { user_id?: unknown; channel_id?: unknown };
  if (!snowflake(row.user_id) || (row.channel_id !== null && !snowflake(row.channel_id))) return null;
  return { memberId: row.user_id, channelId: row.channel_id };
}

export function createGatewayVoiceMinutes(allowed: ReadonlySet<string>) {
  const guilds = new Map<string, Guild>();
  const minuteOf = (now: number) => Math.floor(now / minuteMs) * minuteMs;
  let last = 0;
  let currentMinute = -1;

  function advance(now: number) {
    if (now < last || now - last >= minuteMs * 2) disconnect();
    last = now;
    const minute = minuteOf(now);
    if (minute === currentMinute) return [];
    const previous = currentMinute;
    currentMinute = minute;
    const result: StatsMinuteEnvelope[] = [];
    for (const [id, state] of guilds) {
      if (state.activeFrom <= previous && previous === minute - minuteMs && state.changes) {
        const output = statsMinuteEnvelope(id, 'voice', previous, summarizeVoiceMinute(previous, true, state.start, state.changes));
        if (output) result.push(output);
      }
      state.start = new Map(state.present);
      state.changes = [];
    }
    return result;
  }

  function disconnect() { guilds.clear(); last = 0; currentMinute = -1; }

  function observe(type: string, raw: unknown, now: number) {
    const result = advance(now);
    if (!raw || typeof raw !== 'object') return result;
    const data = raw as { id?: unknown; guild_id?: unknown; unavailable?: boolean; voice_states?: unknown };
    const guildId = type === 'GUILD_CREATE' || type === 'GUILD_DELETE' ? data.id : data.guild_id;
    if (!snowflake(guildId) || !allowed.has(guildId)) return result;
    if (type === 'GUILD_DELETE' || type === 'GUILD_CREATE') {
      guilds.delete(guildId);
      if (type !== 'GUILD_CREATE' || data.unavailable === true || !Array.isArray(data.voice_states) ||
          data.voice_states.length > maxParticipants) return result;
      const present = new Map<string, string>();
      for (const rawState of data.voice_states) {
        const voice = parseState(rawState);
        if (!voice || !voice.channelId || present.has(voice.memberId)) return result;
        present.set(voice.memberId, voice.channelId);
      }
      guilds.set(guildId, { activeFrom: minuteOf(now) + minuteMs, present, start: new Map(), changes: [] });
    } else if (type === 'VOICE_STATE_UPDATE') {
      const state = guilds.get(guildId);
      if (!state) return result; // A delta alone never establishes coverage.
      const voice = parseState(raw);
      if (!voice) { guilds.delete(guildId); return result; }
      if ((state.present.get(voice.memberId) ?? null) === voice.channelId) return result;
      if (!voice.channelId) state.present.delete(voice.memberId);
      else state.present.set(voice.memberId, voice.channelId);
      if (state.present.size > maxParticipants) { guilds.delete(guildId); return result; }
      if (state.changes && state.changes.length < maxChanges) state.changes.push({ ...voice, observedAt: now });
      else state.changes = null;
    }
    return result;
  }

  return { advance, disconnect, observe };
}
