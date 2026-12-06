import { isCounterNameTemplate, renderCounterName, statsDayMs } from '../../shared/community-stats';
import type { CommunityStatsResponse, CounterPreview, StatsCounterBinding, StatsModule } from '../../shared/community-stats';
import { parseError, readGuildWithRetry } from './guild-read-retry';

export interface CommunityStatsClient {
  read(guildId: string, days: number): Promise<CommunityStatsResponse>;
  setEnabled(guildId: string, metric: StatsModule, enabled: boolean): Promise<void>;
  setExclusions(guildId: string, excludedChannels: string[]): Promise<void>;
  purge(guildId: string): Promise<void>;
  readCounters(guildId: string): Promise<StatsCounterBinding[]>;
  scheduleCounter(guildId: string, channelId: string, minutes: number | null): Promise<void>;
  detachCounter(guildId: string, channelId: string): Promise<void>;
  previewCounter(guildId: string, channelId: string, template: string): Promise<CounterPreview>;
  applyCounter(guildId: string, template: string, preview: CounterPreview): Promise<void>;
}

export function createCommunityStatsClient(csrfToken: () => string | null): CommunityStatsClient {
  const path = (guildId: string) => `/api/guilds/${encodeURIComponent(guildId)}/stats`;
  async function write(guildId: string, method: 'PATCH' | 'DELETE', body: object) {
    const response = await fetch(path(guildId), {
      method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() ?? '' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw await parseError(response);
    return response;
  }
  return {
    read: (guildId, days) => readGuildWithRetry(`${path(guildId)}?days=${days}`,
      (response) => response.json() as Promise<CommunityStatsResponse>),
    setEnabled: async (guildId, metric, enabled) => { await write(guildId, 'PATCH', { metric, enabled }); },
    setExclusions: async (guildId, excludedChannels) => { await write(guildId, 'PATCH', { excludedChannels }); },
    purge: async (guildId) => { await write(guildId, 'DELETE', { confirmGuildId: guildId }); },
    readCounters: (guildId) => readGuildWithRetry(`${path(guildId)}?counter=all`,
      (response) => response.json() as Promise<StatsCounterBinding[]>),
    scheduleCounter: async (guildId, channelId, minutes) => { await write(guildId, 'PATCH', { action: 'scheduleCounter', channelId, minutes }); },
    detachCounter: async (guildId, channelId) => { await write(guildId, 'PATCH', { action: 'detachCounter', channelId }); },
    previewCounter: async (guildId, channelId, template) => {
      const result = await write(guildId, 'PATCH', { action: 'previewCounter', channelId, template });
      return result.json() as Promise<CounterPreview>;
    },
    applyCounter: async (guildId, template, preview) => {
      await write(guildId, 'PATCH', { action: 'applyCounter', template, ...preview });
    },
  };
}

/** Never uses the production API. Fixture counters and opt-ins are in memory. */
export function createFixtureCommunityStatsClient(): CommunityStatsClient {
  const metrics = new Map<string, Partial<Record<StatsModule, number>>>();
  const exclusions = new Map<string, string[]>();
  const bindings = new Map<string, Map<string, StatsCounterBinding>>();
  return {
    async read(guildId, days) {
      const now = Date.now();
      const flags = metrics.get(guildId) ?? {};
      return {
        from: now - days * statsDayMs, until: now, collectingSince: flags.membership ?? null,
        lastMembershipObservation: null, intakeEnabled: false, buckets: [],
        activity: { messages: [], voice: [], messagesSince: flags.messages ?? null,
          voiceSince: flags.voice ?? null, excludedChannels: exclusions.get(guildId) ?? [], lastReceivedAt: null },
      };
    },
    async setEnabled(id, metric, enabled) {
      const next = { ...metrics.get(id) };
      if (enabled) next[metric] = next[metric] ?? Date.now();
      else delete next[metric];
      metrics.set(id, next);
    },
    async setExclusions(id, channels) { exclusions.set(id, [...channels]); },
    async purge(id) { metrics.delete(id); exclusions.delete(id); },
    async readCounters(id) { return [...(bindings.get(id)?.values() ?? [])]; },
    async scheduleCounter(id, channelId, minutes) {
      const binding = bindings.get(id)?.get(channelId);
      if (!binding) throw new Error('Save a counter before configuring a refresh.');
      Object.assign(binding, { refreshIntervalMinutes: minutes, refreshDueAt: minutes ? Date.now() + minutes * 60_000 : null,
        refreshError: null, refreshAvailable: false });
    },
    async detachCounter(id, channelId) { bindings.get(id)?.delete(channelId); },
    async previewCounter(id, channelId, template) {
      if (!/^\d{17,20}$/.test(channelId) || !isCounterNameTemplate(template)) throw new Error('Enter a channel ID and use {count}, {online}, or {boosts} in the name.');
      return { channelId, currentName: bindings.get(id)?.get(channelId)?.expectedName ?? 'Fixture counter',
        proposedName: renderCounterName(template, { '{count}': 123, '{online}': 35, '{boosts}': 8 })!, approximateMembers: 123 };
    },
    async applyCounter(id, template, preview) {
      const current = bindings.get(id) ?? new Map<string, StatsCounterBinding>();
      current.set(preview.channelId, { ...current.get(preview.channelId), channelId: preview.channelId, template, expectedName: preview.proposedName,
        nextAttemptAt: Date.now(), outcome: 'ready' });
      bindings.set(id, current);
    },
  };
}
