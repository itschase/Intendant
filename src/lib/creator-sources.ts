import { parseCreatorFeedSource } from '../../shared/creator-feed-sources';
import { MAX_CREATOR_SECTIONS, type CreatorHub } from '../../shared/creator-hub';
import type { SocialProviderId, SocialWorkspaceResponse } from '../../shared/types';

type Surface = 'creator-hub' | 'social';

const sourceDraftTtlMs = 10 * 60 * 1_000;
const makeKey = (guildId: string, surface: Surface) => 'intendant.source-draft.' + guildId + '.' + surface;
const isGuildId = (guildId: string) => /^\d{17,20}$/.test(guildId);

export function alertProviderForProfile(profile: string): SocialProviderId | null {
  const provider = parseCreatorFeedSource(profile)?.platform;
  return provider === 'YouTube' ? 'youtube' : provider === 'Twitch' ? 'twitch' : provider === 'Kick' ? 'kick' : null;
}

function verifiedDraftUrl(surface: Surface, url: unknown): string | null {
  const profile = parseCreatorFeedSource(url);
  return profile && (surface === 'creator-hub' || alertProviderForProfile(profile.url)) ? profile.url : null;
}

export interface CreatorSourceDraft {
  url: string;
  expiresAt: number;
}

export function saveCreatorSourceDraft(guildId: string, surface: Surface, rawUrl: string): boolean {
  const url = verifiedDraftUrl(surface, rawUrl);
  if (!isGuildId(guildId) || !url) return false;
  try {
    const previous = readCreatorSourceDraft(guildId, surface);
    if (previous) return previous.url === url;
    window.sessionStorage.setItem(makeKey(guildId, surface), JSON.stringify({ url, expiresAt: Date.now() + sourceDraftTtlMs }));
    return true;
  } catch { return false; }
}

export function readCreatorSourceDraft(guildId: string, surface: Surface): CreatorSourceDraft | null {
  if (!isGuildId(guildId)) return null;
  try {
    const row = JSON.parse(window.sessionStorage.getItem(makeKey(guildId, surface)) ?? 'null');
    const url = verifiedDraftUrl(surface, row?.url);
    const expiresAt = row?.expiresAt;
    const now = Date.now();
    return url && typeof expiresAt === 'number' && expiresAt > now && expiresAt <= now + sourceDraftTtlMs
      ? { url, expiresAt } : null;
  } catch { return null; }
}

export function clearCreatorSourceDraft(guildId: string, surface: Surface, draft: CreatorSourceDraft | null): void {
  if (!draft || !isGuildId(guildId)) return;
  try {
    const current = readCreatorSourceDraft(guildId, surface);
    if (current?.url === draft.url && current.expiresAt === draft.expiresAt) window.sessionStorage.removeItem(makeKey(guildId, surface));
  } catch { /* The unsaved form still opens if storage is unavailable after reading. */ }
}

const platformLabels: Record<SocialProviderId, string> = {
  twitch: 'Twitch', youtube: 'YouTube', rss: 'RSS', kick: 'Kick', github: 'GitHub', bluesky: 'Bluesky',
};

export interface CreatorSourceEntry {
  key: string;
  platform: string;
  name: string;
  address: string;
  profileUrl: string | null;
  hubMode: 'feed' | 'profile link' | 'curated' | 'extra link' | null;
  hubCount: number;
  alerts: Array<{ id: string; name: string; enabled: boolean; channelName: string; channelId: string;
    threadId: string | null; events: Array<{ id: string; label: string }> }>;
}

/** One row per exact canonical profile. Unproven provider aliases and manual titles never merge. */
export function collectCreatorSources(hub: CreatorHub | null, social: SocialWorkspaceResponse | null): CreatorSourceEntry[] {
  const entries = new Map<string, CreatorSourceEntry>();
  hub?.sections.forEach((section, index) => {
    const profile = parseCreatorFeedSource(section.profileUrl);
    const key = profile?.url ?? 'hub:' + index;
    const existing = entries.get(key);
    if (existing) { existing.hubCount++; return; }
    entries.set(key, { key, platform: profile?.platform ?? section.platform, name: section.titleOverride || section.displayName || section.handle,
      address: profile?.url ?? section.profileUrl, profileUrl: profile?.url ?? null,
      hubMode: section.mode === 'automatic' ? 'feed' : section.mode === 'links' ? 'profile link' : 'curated', hubCount: 1, alerts: [] });
  });

  hub?.profileLinks?.forEach(link => {
    const profile = parseCreatorFeedSource(link.url);
    const key = profile?.url ?? 'hub-link:' + link.url;
    const existing = entries.get(key);
    if (existing) { existing.hubCount++; return; }
    entries.set(key, {
      key, platform: profile?.platform ?? 'Social link', name: link.label,
      address: profile?.url ?? link.url, profileUrl: profile?.url ?? null,
      hubMode: 'extra link', hubCount: 1, alerts: [],
    });
  });

  social?.rules.forEach(rule => {
    if (rule.guildId !== social.guild.id) return;
    const source = rule.source;
    const profile = parseCreatorFeedSource(source.canonicalUrl);
    const knownProfile = profile && alertProviderForProfile(profile.url) === rule.provider ? profile : null;
    const key = knownProfile?.url ?? 'alert:' + rule.provider + ':' + (source.id || rule.sourceId);
    const row = entries.get(key) ?? {
      key, platform: platformLabels[rule.provider], name: source.displayName || source.handle || rule.name,
      address: knownProfile?.url ?? source.canonicalUrl ?? source.handle, profileUrl: knownProfile?.url ?? null,
      hubMode: null, hubCount: 0, alerts: [],
    };
    const eventLabels = new Map(social.capabilities.find(cap => cap.provider === rule.provider)?.eventTypes.map(event => [event.id, event.label]));
    row.alerts.push({ id: rule.id, name: rule.name, enabled: rule.enabled, channelName: rule.channelName,
      channelId: rule.channelId, threadId: rule.threadId,
      events: [...new Set(rule.eventTypes)].map(id => ({ id, label: eventLabels.get(id) ?? id })) });
    entries.set(key, row);
  });
  return [...entries.values()].sort((a, b) => a.platform.localeCompare(b.platform) || a.name.localeCompare(b.name));
}

export type CreatorSourceFilter = 'all' | 'ready-alert' | 'ready-hub' | 'review' | 'configured';

export function reviewCreatorSource(entry: CreatorSourceEntry, hub: CreatorHub | null, social: SocialWorkspaceResponse | null) {
  const provider = entry.profileUrl ? alertProviderForProfile(entry.profileUrl) : null;
  const capability = provider ? social?.capabilities.find(cap => cap.provider === provider) : undefined;
  const validChannel = social?.channelsStatus === 'available' &&
    social.availableChannels.some(channel => !channel.isThread && channel.botCanSend && channel.botCanEmbed);
  const dueAlert = entry.hubMode && !entry.alerts.length && entry.profileUrl;
  const dueHub = (entry.hubMode === 'extra link' || (!entry.hubMode && entry.alerts.length > 0)) && entry.profileUrl;
  const readyAlert = !!(dueAlert && capability?.ready && validChannel);
  const readyHub = !!(dueHub && hub && hub.sections.length < MAX_CREATOR_SECTIONS);
  const overlap = new Map<string, string[]>();
  const enabled = entry.alerts.filter(alert => alert.enabled && alert.channelId);
  // Same source, exact destination, same event, and both enabled; never guess across providers.
  const groups = new Map<string, { label: string; ids: string[] }>();
  for (const alert of enabled) for (const event of alert.events) {
    const key = JSON.stringify([alert.channelId, alert.threadId, event.id]);
    const group = groups.get(key) ?? { label: event.label, ids: [] };
    group.ids.push(alert.id);
    groups.set(key, group);
  }
  for (const { ids, label } of groups.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      const events = overlap.get(id) ?? [];
      events.push(label);
      overlap.set(id, events);
    }
  }
  const note = dueAlert && social && !readyAlert
    ? !provider ? 'This profile does not have a supported Social Alerts provider.'
      : !capability?.ready ? 'Alert provider setup is not ready.'
        : 'No eligible alert channel was verified.'
    : dueHub && hub && !readyHub ? 'Creator Hub has no open account slots.'
      : null;
  const filters = new Set<CreatorSourceFilter>(['all']);
  if (readyAlert) filters.add('ready-alert');
  if (readyHub) filters.add('ready-hub');
  if (entry.hubCount && entry.alerts.length) filters.add('configured');
  if (overlap.size || entry.hubCount > 1) filters.add('review');
  return { readyAlert, readyHub, note, overlap, filters };
}
