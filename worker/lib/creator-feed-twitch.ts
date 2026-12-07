import type { CreatorFeedSource } from '../../shared/creator-feed-sources';
import type { FetchLike } from './discord-api';
import { isConfiguredValue } from './http';

export interface TwitchFeedCredentials {
  TWITCH_CLIENT_ID?: string;
  TWITCH_CLIENT_SECRET?: string;
}

const maxBody = 256 * 1024;

export function twitchFeedConfigured(env?: TwitchFeedCredentials): env is Required<TwitchFeedCredentials> {
  return isConfiguredValue(env?.TWITCH_CLIENT_ID) && isConfiguredValue(env?.TWITCH_CLIENT_SECRET);
}

async function requestJson(fetcher: FetchLike, url: string, options: RequestInit) {
  const response = await fetcher(url, {
    ...options, redirect: 'manual', signal: AbortSignal.timeout(3500),
  });
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBody) {
    void response.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let json = '';
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > maxBody) return null;
      json += decoder.decode(part.value, { stream: true });
    }
    const result: unknown = JSON.parse(json + decoder.decode());
    return object(result);
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function object(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
}

function text(raw: unknown, length: number): string {
  return typeof raw === 'string' ? raw.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, length).trim() : '';
}

function safeImage(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 500) return undefined;
  try {
    const url = new URL(raw.replaceAll('%{width}', '640').replaceAll('%{height}', '360'));
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        /^(?:static-cdn|clips-media-assets[0-9]?)\.jtvnw\.net$/.test(url.hostname)) return url.href;
  } catch { /* Ignore invalid preview media. */ }
}

function clipUrl(raw: unknown, channel: string): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const slug = url.hostname === 'clips.twitch.tv' ? /^\/([A-Za-z0-9_-]{1,150})$/.exec(url.pathname)?.[1] :
      url.hostname === 'www.twitch.tv' ? /^\/([A-Za-z0-9_]{1,25})\/clip\/([A-Za-z0-9_-]{1,150})$/.exec(url.pathname) : undefined;
    const identity = typeof slug === 'string' ? slug : slug?.[1].toLowerCase() === channel ? slug[2] : undefined;
    return identity ? 'https://clips.twitch.tv/' + identity : null;
  } catch { return null; }
}

export async function fetchTwitchCreatorFeed(
  source: CreatorFeedSource,
  fetcher: FetchLike,
  env: Required<TwitchFeedCredentials>,
) {
  const token = await requestJson(fetcher, 'https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.TWITCH_CLIENT_ID, client_secret: env.TWITCH_CLIENT_SECRET, grant_type: 'client_credentials' }),
  });
  // The app token stays scoped to this lookup; nothing is written to the feed cache, logs or client.
  if (typeof token?.access_token !== 'string' || !/^[A-Za-z0-9._~+-]{1,1000}$/.test(token.access_token)) return null;
  const headers = { 'Client-ID': env.TWITCH_CLIENT_ID, Authorization: 'Bearer ' + token.access_token };
  const helix = async (path: 'users' | 'videos' | 'clips', params: Record<string, string>) => {
    const body = await requestJson(fetcher, 'https://api.twitch.tv/helix/' + path + '?' + new URLSearchParams(params), { headers });
    return Array.isArray(body?.data) ? body.data : null;
  };
  const users = await helix('users', { login: source.handle });
  const user = object(users?.[0]);
  if (typeof user?.id !== 'string' || !/^[0-9]{1,30}$/.test(user.id) || user.login !== source.handle) return null;
  const archive = await helix('videos', { user_id: user.id, type: 'archive', sort: 'time', first: '6' });
  if (!archive) return null;
  type TwitchPost = { title: string; url: string; imageUrl?: string; publishedAt: string };
  const map = (items: unknown[], clips: boolean): TwitchPost[] => items.slice(0, 20).flatMap(raw => {
    const item = object(raw);
    if (!item || (clips ? item.broadcaster_id : item.user_id) !== user.id || typeof item.created_at !== 'string') return [];
    const ms = Date.parse(item.created_at);
    if (!Number.isFinite(ms)) return [];
    const url = clips ? clipUrl(item.url, source.handle) : typeof item.id === 'string' && /^[0-9]{1,30}$/.test(item.id)
      ? 'https://www.twitch.tv/videos/' + item.id : null;
    if (!url) return [];
    const imageUrl = safeImage(item.thumbnail_url);
    return [{ title: text(item.title, 80) || (clips ? 'Twitch clip' : 'Twitch broadcast'), url,
      ...(imageUrl ? { imageUrl } : {}), publishedAt: new Date(ms).toISOString() }];
  });
  let posts = map(archive, false);
  if (archive.length && !posts.length) return null;
  if (!posts.length) {
    const end = Date.now();
    const clips = await helix('clips', {
      broadcaster_id: user.id, first: '20',
      started_at: new Date(end - 7 * 24 * 3600 * 1000).toISOString(), ended_at: new Date(end).toISOString(),
    });
    if (!clips) return null;
    posts = map(clips, true);
    if (clips.length && !posts.length) return null;
  }
  const avatarUrl = safeImage(user.profile_image_url);
  const seen = new Set<string>();
  return {
    profile: { platform: 'Twitch' as const, handle: source.handle, label: text(user.display_name, 80) || source.handle,
      url: source.url, ...(avatarUrl ? { avatarUrl } : {}) },
    posts: posts.sort((a,b) => b.publishedAt.localeCompare(a.publishedAt)).filter(post => {
      if (seen.has(post.url)) return false;
      seen.add(post.url);
      return true;
    }),
  };
}
