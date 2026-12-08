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

type GraphResult = { body: Record<string, unknown> | null; invalidFields?: true };

async function readGraph(fetcher: FetchLike, env: Required<InstagramFeedCredentials>, path: string, fields: string, limit?: number): Promise<GraphResult> {
  const url = new URL('https://graph.instagram.com/' + env.CREATOR_INSTAGRAM_GRAPH_VERSION + '/' + path);
  url.searchParams.set('fields', fields);
  if (limit) url.searchParams.set('limit', String(limit));
  const response = await fetcher(url, {
    headers: { Authorization: 'Bearer ' + env.CREATOR_INSTAGRAM_ACCESS_TOKEN, Accept: 'application/json' },
    redirect: 'manual', signal: AbortSignal.timeout(3500),
  });
  if ((!response.ok && response.status !== 400) || !response.body || Number(response.headers.get('content-length')) > maxBody) {
    void response.body?.cancel().catch(() => undefined);
    return { body: null };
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
      if (size > maxBody) return { body: null };
      json += decoder.decode(part.value, { stream: true });
    }
    const body = object(JSON.parse(json + decoder.decode()));
    const error = object(body?.error);
    if (response.status === 400 && error?.code === 100 && typeof error.message === 'string' &&
        /(?:non[- ]?existing field|unknown field|invalid field|unsupported field|cannot query field)/i.test(error.message)) {
      return { body: null, invalidFields: true };
    }
    return { body: response.ok && body && !Object.hasOwn(body, 'error') ? body : null };
  } catch {
    return { body: null };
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
  try {
    if (decodeURIComponent(url.pathname).includes(token) || [...url.searchParams.values()].some(value => value.includes(token))) return undefined;
  } catch { return undefined; }
  url.hash = '';
  return url.href.length <= 500 ? url.href : undefined;
}

function postUrl(raw: unknown) {
  const url = safeUrl(raw);
  if (!url || !/^(?:www\.)?instagram\.com$/.test(url.hostname)) return null;
  const match = /^\/(p|reel|tv)\/([A-Za-z0-9_-]{1,100})\/?$/.exec(url.pathname);
  return match ? 'https://www.instagram.com/' + match[1] + '/' + match[2] + '/' : null;
}

function imageForMedia(item: Record<string, unknown>, token: string) {
  if (item.media_type === 'VIDEO') return safeImage(item.thumbnail_url, token);
  if (item.media_type === 'IMAGE') return safeImage(item.media_url, token);
  if (item.media_type !== 'CAROUSEL_ALBUM') return undefined;
  const children = object(item.children)?.data;
  if (Array.isArray(children)) {
    for (const raw of children.slice(0, 2)) {
      const child = object(raw);
      const image = child && (child.media_type === 'VIDEO'
        ? safeImage(child.thumbnail_url, token)
        : child.media_type === 'IMAGE' ? safeImage(child.media_url, token) : undefined);
      if (image) return image;
    }
  }
  // A carousel may itself point at its cover. Never substitute a video URL
  // for a thumbnail when Meta returns a video as the original media.
  const fallback = safeImage(item.media_url, token);
  return fallback && !/\.(?:mp4|mov|webm|m4v)$/i.test(new URL(fallback).pathname) ? fallback : undefined;
}

function safeText(raw: unknown, token: string, limit: number) {
  return typeof raw === 'string' && !raw.includes(token)
    ? raw.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, limit).replace(/[\uD800-\uDBFF]$/, '').trim()
    : '';
}

export async function fetchInstagramCreatorFeed(source: CreatorFeedSource, fetcher: FetchLike, env: Required<InstagramFeedCredentials>) {
  if (!instagramFeedConfigured(source, env)) return null;
  const identityFields = 'user_id,username';
  const profileResponse = await readGraph(fetcher, env, 'me', identityFields + ',name,profile_picture_url');
  const profile = profileResponse.invalidFields ? (await readGraph(fetcher, env, 'me', identityFields)).body : profileResponse.body;
  if (!profile || typeof profile.username !== 'string' || profile.username.toLowerCase() !== source.handle) return null;
  const id = typeof profile.user_id === 'string' ? profile.user_id : typeof profile.id === 'string' ? profile.id : '';
  if (!/^\d{1,30}$/.test(id)) return null;
  const mediaFields = 'caption,media_type,media_url,thumbnail_url,permalink,timestamp';
  const mediaResponse = await readGraph(fetcher, env, id + '/media', mediaFields + ',children.limit(2){media_type,media_url,thumbnail_url}', maxPosts);
  const body = mediaResponse.invalidFields ? (await readGraph(fetcher, env, id + '/media', mediaFields, maxPosts)).body : mediaResponse.body;
  if (!Array.isArray(body?.data)) return null;
  const seen = new Set<string>();
  const posts = body.data.slice(0, maxPosts).flatMap(raw => {
    const item = object(raw);
    if (!item || (item.media_type !== 'VIDEO' && item.media_type !== 'IMAGE' && item.media_type !== 'CAROUSEL_ALBUM')) return [];
    const url = postUrl(item.permalink);
    const published = typeof item.timestamp === 'string' ? Date.parse(item.timestamp) : NaN;
    if (!url || !Number.isFinite(published)) return [];
    const imageUrl = imageForMedia(item, env.CREATOR_INSTAGRAM_ACCESS_TOKEN);
    const title = safeText(item.caption, env.CREATOR_INSTAGRAM_ACCESS_TOKEN, 80);
    return [{ title: title || (item.media_type === 'VIDEO' ? 'Instagram video' : 'Instagram post'), url,
      ...(imageUrl ? { imageUrl } : {}), publishedAt: new Date(published).toISOString() }];
  }).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).filter(post => {
    if (seen.has(post.url)) return false;
    seen.add(post.url);
    return true;
  });
  if (body.data.length && !posts.length) return null;
  const avatarUrl = safeImage(profile.profile_picture_url, env.CREATOR_INSTAGRAM_ACCESS_TOKEN);
  const label = safeText(profile.name, env.CREATOR_INSTAGRAM_ACCESS_TOKEN, 80) || source.handle;
  return { profile: { platform: 'Instagram' as const, handle: source.handle, label, url: source.url,
    ...(avatarUrl ? { avatarUrl } : {}) }, posts };
}
