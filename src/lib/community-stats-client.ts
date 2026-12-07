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
    const init = {
      method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() ?? '' },
      body: JSON.stringify(body),
    } as const;
    const response = await fetch(path(guildId), init);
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
