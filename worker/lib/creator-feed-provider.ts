import { creatorFeedProviderHint, parseCreatorFeedSource, type CreatorFeedPlatform, type CreatorFeedSource } from '../../shared/creator-feed-sources';
import { MAX_CREATOR_CARDS } from '../../shared/creator-hub';
import type { FetchLike } from './discord-api';
import { fetchYouTubeChannelAvatar, resolveYouTubeChannel, safeYouTubeChannelAvatar } from './youtube-channel';
import { getYouTubeRecentUploads } from './youtube-uploads';
import { resolveYouTubeThumbnail, youtubeThumbnailUrl, youtubeVideoIdFromThumbnail, youtubeVideoIdFromUrl } from './youtube-thumbnail';
import { fetchTwitchCreatorFeed, twitchFeedConfigured, type TwitchFeedCredentials } from './creator-feed-twitch';

import { fetchInstagramCreatorFeed, instagramFeedConfigured, type InstagramFeedCredentials } from './creator-feed-instagram';

export const MAX_CREATOR_PROVIDER_REQUESTS = 6;

type CreatorFeedCredentials = TwitchFeedCredentials & InstagramFeedCredentials;

/** A server secret opts in exactly one guild. Other servers never receive it in a provider call. */
export function creatorFeedEnvForGuild(env: CreatorFeedCredentials, guildId: string): CreatorFeedCredentials {
  return {
    TWITCH_CLIENT_ID: env.TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET: env.TWITCH_CLIENT_SECRET,
    ...(env.CREATOR_INSTAGRAM_GUILD_ID === guildId && {
      CREATOR_INSTAGRAM_GUILD_ID: guildId, CREATOR_INSTAGRAM_USERNAME: env.CREATOR_INSTAGRAM_USERNAME,
      CREATOR_INSTAGRAM_ACCESS_TOKEN: env.CREATOR_INSTAGRAM_ACCESS_TOKEN,
      CREATOR_INSTAGRAM_GRAPH_VERSION: env.CREATOR_INSTAGRAM_GRAPH_VERSION,
    }),
  };
}

export interface VerifiedCreatorFeedProfile {
  platform: 'YouTube' | 'Twitch' | 'Instagram';
  handle: string;
  label: string;
  url: string;
  avatarUrl?: string;
}

export type VerifiedYouTubeFeedProfile = VerifiedCreatorFeedProfile;
export type CreatorFeedResult = {
  status: 'ok';
  profile: VerifiedCreatorFeedProfile;
  posts: Array<{ title: string; url: string; imageUrl?: string; publishedAt: string }>;
} | {
  status: 'unsupported' | 'invalid' | 'unavailable';
  platform?: CreatorFeedPlatform;
  message: string;
};

export function creatorFeedConnectionReady(platform: CreatorFeedPlatform, env?: CreatorFeedCredentials, source?: CreatorFeedSource): boolean {
  return platform === 'YouTube' || (platform === 'Twitch' && twitchFeedConfigured(env))
    || (platform === 'Instagram' && !!source && instagramFeedConfigured(source, env));
}

function line(value: string, length: number): string {
  return value.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, length).trim();
}

/** Only recognized profile paths reach external providers. Worker never fetches a submitted URL directly. */
export async function refreshCreatorFeed(
  profileUrl: string,
  fetcher: FetchLike = fetch,
  cache?: { sourceUrl: string; profile: VerifiedCreatorFeedProfile },
  env?: CreatorFeedCredentials,
  previousYouTubeLeadThumbnail?: string,
  forceMedia = false,
): Promise<CreatorFeedResult> {
  const source = parseCreatorFeedSource(profileUrl);
  if (!source) return { status: 'invalid', message: 'Enter a YouTube, Twitch, Kick, TikTok or Instagram profile URL, not a post link.' };
  if (!creatorFeedConnectionReady(source.platform, env, source)) {
    return { status: 'unsupported', platform: source.platform, message: source.platform === 'YouTube' ? 'YouTube is unavailable.' : creatorFeedProviderHint(source.platform) };
  }
  let remaining = MAX_CREATOR_PROVIDER_REQUESTS;
  const bounded: FetchLike = (...args) => {
    if (remaining-- <= 0) return Promise.reject(new Error('Creator feed request budget reached'));
    return fetcher(...args);
  };
  if (source.platform === 'Instagram' && instagramFeedConfigured(source, env)) {
    try {
      const result = await fetchInstagramCreatorFeed(source, bounded, env);
      if (result) return { status: 'ok', profile: result.profile, posts: result.posts.slice(0, MAX_CREATOR_CARDS) };
    } catch { /* Preserve existing cards without exposing provider errors or credentials. */ }
    return { status: 'unavailable', platform: source.platform, message: 'Could not load recent Instagram posts. Check the connected professional account and try again.' };
  }
  if (source.platform === 'Twitch' && twitchFeedConfigured(env)) {
    try {
      const result = await fetchTwitchCreatorFeed(source, bounded, env);
      if (result) return { status: 'ok', profile: result.profile, posts: result.posts.slice(0, MAX_CREATOR_CARDS) };
    } catch { /* Preserve saved cards after a provider failure. */ }
    return { status: 'unavailable', platform: source.platform, message: 'Could not load recent Twitch content. Check the channel and Twitch app connection.' };
  }
  try {
    // This cache is server-owned evidence from a previous successful import, never supplied by the client.
    const trusted = cache?.sourceUrl === source.url && cache.profile.platform === 'YouTube' ? cache.profile : undefined;
    const cachedId = trusted && /^https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})$/.exec(trusted.url)?.[1];
    const channel = trusted && cachedId ? {
      ok: true as const, externalId: cachedId, canonicalUrl: trusted.url,
      displayName: trusted.label, avatarUrl: safeYouTubeChannelAvatar(trusted.avatarUrl),
    } : await resolveYouTubeChannel(source.url, bounded);
    if (!channel.ok) {
      return {
        // A previously resolvable channel might now serve a consent, outage or regional page.
        status: 'unavailable', platform: source.platform, message: 'YouTube could not resolve this channel. Check the URL and try again.',
      };
    }
    const uploads = await getYouTubeRecentUploads(channel.externalId, bounded);
    if (!uploads) {
      return { status: 'unavailable', platform: source.platform, message: 'Could not load recent YouTube uploads. Try again later.' };
    }
    const avatarUrl = forceMedia && cachedId
      ? await fetchYouTubeChannelAvatar(channel.externalId, bounded) ?? channel.avatarUrl
      : channel.avatarUrl ?? await fetchYouTubeChannelAvatar(channel.externalId, bounded);
    const author = uploads[0]?.authorName;
    const label = line((author && author !== channel.externalId ? author : channel.displayName), 80) || source.handle;
    const newest = uploads.filter(upload => Number.isFinite(Date.parse(upload.publishedAt))).slice(0, MAX_CREATOR_CARDS);
    const leadId = newest[0]?.id;
    let leadThumbnail: string | undefined;
    if (leadId) {
      const max = youtubeThumbnailUrl(leadId, 'maxresdefault');
      // A fallback may be from a temporary CDN failure; retry only during the next normal refresh.
      const previousWasMax = !!previousYouTubeLeadThumbnail?.endsWith('/maxresdefault.jpg')
        && youtubeVideoIdFromThumbnail(previousYouTubeLeadThumbnail) === leadId;
      if (forceMedia || !previousWasMax) leadThumbnail = await resolveYouTubeThumbnail(leadId, bounded);
      if (previousWasMax) leadThumbnail = max;
    }
    const posts = newest.map((upload, i) => {
      const max = youtubeThumbnailUrl(upload.id, 'maxresdefault');
      return {
        title: line(upload.title, 80) || 'YouTube video',
        url: upload.url,
        imageUrl: i === 0 ? leadThumbnail : previousYouTubeLeadThumbnail === max ? max : youtubeThumbnailUrl(upload.id, 'mqdefault'),
        publishedAt: new Date(upload.publishedAt).toISOString(),
      };
    });
    return {
      status: 'ok', profile: { platform: 'YouTube', handle: source.handle, label, url: channel.canonicalUrl, ...(avatarUrl ? { avatarUrl } : {}) },
      posts,
    };
  } catch {
    return { status: 'unavailable', platform: source.platform, message: 'Could not load this YouTube profile right now. Try again later.' };
  }
}

/** Refresh artwork only: no draft, database, or Discord mutation. Preserve the editor's card choices. */
export async function repairCreatorMedia(
  profileUrl: string,
  cards: readonly { url: string; imageUrl?: string }[],
  fetcher: FetchLike,
  env?: CreatorFeedCredentials,
): Promise<{ avatarUrl?: string; cards: { url: string; imageUrl: string }[] } | null> {
  const source = parseCreatorFeedSource(profileUrl);
  if (!source || !creatorFeedConnectionReady(source.platform, env, source)) return null;
  if (source.platform !== 'YouTube') {
    const fresh = await refreshCreatorFeed(source.url, fetcher, undefined, env);
    if (fresh.status !== 'ok') return null;
    const canonical = (url: string) => {
      try { const parsed = new URL(url); return parsed.origin.toLowerCase() + parsed.pathname.replace(/\/$/, ''); }
      catch { return ''; }
    };
    const images = new Map(fresh.posts.filter(post => post.imageUrl).map(post => [canonical(post.url), post.imageUrl!]));
    return {
      ...(fresh.profile.avatarUrl && { avatarUrl: fresh.profile.avatarUrl }),
      cards: cards.slice(0, MAX_CREATOR_CARDS).flatMap(card => {
        const imageUrl = images.get(canonical(card.url));
        return imageUrl ? [{ url: card.url, imageUrl }] : [];
      }),
    };
  }
  let remaining = MAX_CREATOR_PROVIDER_REQUESTS;
  const bounded: FetchLike = (...args) => {
    if (remaining-- <= 0) return Promise.reject(new Error('Creator media request budget reached'));
    return fetcher(...args);
  };
  // Reserve one bounded probe per unique reviewed video before resolving the
  // channel. That keeps a redirecting handle from starving thumbnail repairs.
  const reviewed = cards.slice(0, MAX_CREATOR_CARDS).flatMap(card => {
    const id = youtubeVideoIdFromUrl(card.url);
    return id ? [{ ...card, id }] : [];
  });
  const probes = new Map<string, Promise<string>>();
  for (const { id } of reviewed) {
    if (!probes.has(id)) probes.set(id, resolveYouTubeThumbnail(id, bounded));
  }
  const [channel, repaired] = await Promise.all([
    resolveYouTubeChannel(source.url, bounded),
    Promise.all(reviewed.map(async card => {
      const imageUrl = await probes.get(card.id);
      const max = youtubeThumbnailUrl(card.id, 'maxresdefault');
      // A transient CDN outage must not downgrade a previously verified maxres.
      const hadMax = !!card.imageUrl?.endsWith('/maxresdefault.jpg') && youtubeVideoIdFromThumbnail(card.imageUrl) === card.id;
      return { url: card.url, imageUrl: hadMax ? max : imageUrl! };
    })),
  ]);
  const avatarUrl = channel.ok ? channel.avatarUrl ?? await fetchYouTubeChannelAvatar(channel.externalId, bounded) : undefined;
  return { ...(avatarUrl && { avatarUrl }), cards: repaired };
}
