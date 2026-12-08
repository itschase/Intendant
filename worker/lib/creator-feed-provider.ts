import { creatorFeedProviderHint, parseCreatorFeedSource, type CreatorFeedPlatform } from '../../shared/creator-feed-sources';
import { MAX_CREATOR_CARDS } from '../../shared/creator-hub';
import type { FetchLike } from './discord-api';
import { fetchYouTubeChannelAvatar, resolveYouTubeChannel, safeYouTubeChannelAvatar } from './youtube-channel';
import { getYouTubeRecentUploads } from './youtube-uploads';
import { resolveYouTubeThumbnail, youtubeThumbnailUrl } from './youtube-thumbnail';
import { fetchTwitchCreatorFeed, twitchFeedConfigured, type TwitchFeedCredentials } from './creator-feed-twitch';

export const MAX_CREATOR_PROVIDER_REQUESTS = 6;

export interface VerifiedCreatorFeedProfile {
  platform: 'YouTube' | 'Twitch';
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

export function creatorFeedConnectionReady(platform: CreatorFeedPlatform, env?: TwitchFeedCredentials): boolean {
  return platform === 'YouTube' || (platform === 'Twitch' && twitchFeedConfigured(env));
}

function line(value: string, length: number): string {
  return value.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, length).trim();
}

/** Only recognized profile paths reach external providers. Worker never fetches a submitted URL directly. */
export async function refreshCreatorFeed(
  profileUrl: string,
  fetcher: FetchLike = fetch,
  cache?: { sourceUrl: string; profile: VerifiedCreatorFeedProfile },
  env?: TwitchFeedCredentials,
  previousYouTubeLeadThumbnail?: string,
): Promise<CreatorFeedResult> {
  const source = parseCreatorFeedSource(profileUrl);
  if (!source) return { status: 'invalid', message: 'Enter a YouTube, Twitch, Kick, TikTok or Instagram profile URL, not a post link.' };
  if (!creatorFeedConnectionReady(source.platform, env)) {
    return { status: 'unsupported', platform: source.platform, message: source.platform === 'YouTube' ? 'YouTube is unavailable.' : creatorFeedProviderHint(source.platform) };
  }
  let remaining = MAX_CREATOR_PROVIDER_REQUESTS;
  const bounded: FetchLike = (...args) => {
    if (remaining-- <= 0) return Promise.reject(new Error('Creator feed request budget reached'));
    return fetcher(...args);
  };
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
    const avatarUrl = channel.avatarUrl ?? await fetchYouTubeChannelAvatar(channel.externalId, bounded);
    const author = uploads[0]?.authorName;
    const label = line((author && author !== channel.externalId ? author : channel.displayName), 80) || source.handle;
    const newest = uploads.filter(upload => Number.isFinite(Date.parse(upload.publishedAt))).slice(0, MAX_CREATOR_CARDS);
    const leadId = newest[0]?.id;
    let leadThumbnail: string | undefined;
    if (leadId) {
      const max = youtubeThumbnailUrl(leadId, 'maxresdefault');
      const wide = youtubeThumbnailUrl(leadId, 'mqdefault');
      leadThumbnail = previousYouTubeLeadThumbnail === max || previousYouTubeLeadThumbnail === wide
        ? previousYouTubeLeadThumbnail : await resolveYouTubeThumbnail(leadId, bounded);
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
