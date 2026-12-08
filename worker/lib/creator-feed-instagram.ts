import type { CreatorFeedSource } from '../../shared/creator-feed-sources';
import type { FetchLike } from './discord-api';

export interface InstagramFeedCredentials {
  CREATOR_INSTAGRAM_GUILD_ID?: string;
  CREATOR_INSTAGRAM_USERNAME?: string;
  CREATOR_INSTAGRAM_ACCESS_TOKEN?: string;
  CREATOR_INSTAGRAM_GRAPH_VERSION?: string;
}

const maxBody = 96 * 1024;
const maxPosts = 8;

function object(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
}

export function instagramFeedConfigured(source: CreatorFeedSource, env?: InstagramFeedCredentials): env is Required<InstagramFeedCredentials> {
  return source.platform === 'Instagram'
    && /^\d{17,20}$/.test(env?.CREATOR_INSTAGRAM_GUILD_ID ?? '')
    && source.handle === env?.CREATOR_INSTAGRAM_USERNAME
    && /^v[1-9]\d?\.0$/.test(env?.CREATOR_INSTAGRAM_GRAPH_VERSION ?? '')
    && /^[A-Za-z0-9._~+-]{16,2048}$/.test(env?.CREATOR_INSTAGRAM_ACCESS_TOKEN ?? '');
}

async function readGraph(fetcher: FetchLike, env: Required<InstagramFeedCredentials>, path: string, fields: string, limit?: number) {
  const url = new URL('https://graph.instagram.com/' + env.CREATOR_INSTAGRAM_GRAPH_VERSION + '/' + path);
  url.searchParams.set('fields', fields);
  if (limit) url.searchParams.set('limit', String(limit));
  const response = await fetcher(url, {
    headers: { Authorization: 'Bearer ' + env.CREATOR_INSTAGRAM_ACCESS_TOKEN, Accept: 'application/json' },
    redirect: 'manual', signal: AbortSignal.timeout(3500),
  });
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBody) {
    void response.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let size = 0;
  let json = '';
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maxBody) return null;
      json += decoder.decode(part.value, { stream: true });
    }
    const body = object(JSON.parse(json + decoder.decode()));
    return body && !Object.hasOwn(body, 'error') ? body : null;
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function safeUrl(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 500) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch { return null; }
}

function safeImage(raw: unknown, token: string) {
  const url = safeUrl(raw);
  if (!url || !/(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)
    || url.href.includes(token) || [...url.searchParams.keys()].some(key => /token|authorization|bearer/i.test(key))) return undefined;
  url.hash = '';
  return url.href;
}

function postUrl(raw: unknown) {
  const url = safeUrl(raw);
  if (!url || !/^(?:www\.)?instagram\.com$/.test(url.hostname)) return null;
  const match = /^\/(p|reel|tv)\/([A-Za-z0-9_-]{1,100})\/?$/.exec(url.pathname);
  return match ? 'https://www.instagram.com/' + match[1] + '/' + match[2] + '/' : null;
}

export async function fetchInstagramCreatorFeed(source: CreatorFeedSource, fetcher: FetchLike, env: Required<InstagramFeedCredentials>) {
  if (!instagramFeedConfigured(source, env)) return null;
  const profile = await readGraph(fetcher, env, 'me', 'user_id,username');
  if (!profile || typeof profile.username !== 'string' || profile.username.toLowerCase() !== source.handle) return null;
  const id = typeof profile.user_id === 'string' ? profile.user_id : typeof profile.id === 'string' ? profile.id : '';
  if (!/^\d{1,30}$/.test(id)) return null;
  const body = await readGraph(fetcher, env, id + '/media', 'caption,media_type,media_url,thumbnail_url,permalink,timestamp', maxPosts);
  if (!Array.isArray(body?.data)) return null;
  const seen = new Set<string>();
  const posts = body.data.slice(0, maxPosts).flatMap(raw => {
    const item = object(raw);
    if (!item || (item.media_type !== 'VIDEO' && item.media_type !== 'IMAGE' && item.media_type !== 'CAROUSEL_ALBUM')) return [];
    const url = postUrl(item.permalink);
    const published = typeof item.timestamp === 'string' ? Date.parse(item.timestamp) : NaN;
    if (!url || !Number.isFinite(published)) return [];
    const imageUrl = safeImage(item.media_type === 'VIDEO' ? item.thumbnail_url : item.media_url, env.CREATOR_INSTAGRAM_ACCESS_TOKEN);
    const caption = typeof item.caption === 'string' && !item.caption.includes(env.CREATOR_INSTAGRAM_ACCESS_TOKEN) ? item.caption : '';
    const title = caption.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[\uD800-\uDBFF]$/, '').trim();
    return [{ title: title || (item.media_type === 'VIDEO' ? 'Instagram video' : 'Instagram post'), url,
      ...(imageUrl ? { imageUrl } : {}), publishedAt: new Date(published).toISOString() }];
  }).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).filter(post => {
    if (seen.has(post.url)) return false;
    seen.add(post.url);
    return true;
  });
  if (body.data.length && !posts.length) return null;
  return { profile: { platform: 'Instagram' as const, handle: source.handle, label: source.handle, url: source.url }, posts };
}
