
import type { FetchLike } from './discord-api';

const VARIANT = /^https:\/\/(?:i(?:[1-4])?\.ytimg\.com|img\.youtube\.com)\/vi\/([A-Za-z0-9_-]{11})\/(?:mqdefault|hqdefault|sddefault|maxresdefault|hq720|hq720_2)\.jpg$/;

/** A strict video link, not a profile/playlist or a redirect URL. */
export function youtubeVideoIdFromUrl(value: string): string | undefined {
  if (value.length > 500) return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return;
    const onYoutube = /^(?:www\.|m\.)?youtube\.com$/.test(url.hostname);
    const id = url.hostname === 'youtu.be' ? /^\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1] :
      onYoutube && url.pathname === '/watch' && url.searchParams.getAll('v').length === 1 ? url.searchParams.get('v') :
      onYoutube ? /^\/(?:shorts|live)\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1] : undefined;
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : undefined;
  } catch { return; }
}

export function youtubeVideoIdFromThumbnail(url: string): string | undefined {
  return VARIANT.exec(url)?.[1];
}

export function youtubeThumbnailUrl(videoId: string, size: 'mqdefault' | 'maxresdefault' | 'hq720' | 'hq720_2'): string {
  return /^[A-Za-z0-9_-]{11}$/.test(videoId) ? `https://i.ytimg.com/vi/${videoId}/${size}.jpg` : '';
}

export function findSavedYouTubeMaxres(components: unknown, videoId: string): string | undefined {
  if (!Array.isArray(components)) return;
  for (const block of components) {
    if (block?.type === 17 && Array.isArray(block.components)) {
      for (const child of block.components) {
        if (child?.type !== 12 || !Array.isArray(child.items)) continue;
        const url = findMaxresItem(child.items, videoId);
        if (url) return url;
      }
    } else if (block?.type === 12 && Array.isArray(block.items)) {
      const url = findMaxresItem(block.items, videoId);
      if (url) return url;
    }
  }
}
function findMaxresItem(items: unknown[], videoId: string): string | undefined {
  for (const item of items) {
    const url = (item as { media?: { url?: unknown } } | null)?.media?.url;
    if (typeof url === 'string' && url.endsWith('/maxresdefault.jpg') && youtubeVideoIdFromThumbnail(url) === videoId) {
      return youtubeThumbnailUrl(videoId, 'maxresdefault');
    }
  }
}

// Prefer the authored cover, then a wide official frame when YouTube has no HD cover.
const CREATOR_ARTWORK_SIZES = ['maxresdefault', 'hq720', 'hq720_2', 'mqdefault'] as const;

export function preferWideYouTubeThumbnail(videoId: string, fresh: string, previous?: string): string {
  if (!previous || youtubeVideoIdFromThumbnail(previous) !== videoId) return fresh;
  const rank = (url: string) => CREATOR_ARTWORK_SIZES.findIndex(size => url.endsWith('/' + size + '.jpg'));
  const previousRank = rank(previous);
  return previousRank >= 0 && previousRank < rank(fresh)
    ? youtubeThumbnailUrl(videoId, CREATOR_ARTWORK_SIZES[previousRank])
    : fresh;
}

export async function resolveWideYouTubeThumbnail(videoId: string, fetcher: FetchLike): Promise<string> {
  const fallback = youtubeThumbnailUrl(videoId, 'mqdefault');
  if (!fallback) return '';
  const signal = AbortSignal.timeout(1750);
  for (const variant of ['maxresdefault', 'hq720', 'hq720_2'] as const) {
    const url = youtubeThumbnailUrl(videoId, variant);
    try {
      const response = await fetcher(url, { method: 'HEAD', redirect: 'manual', signal });
      if (response.ok && /^image\/jpeg(?:;|$)/i.test(response.headers.get('content-type') ?? '')) return url;
      if (response.status === 429 || response.status >= 500) break;
    } catch { break; }
  }
  return fallback;
}

// Compact and secondary previews do not need to probe alternate HD stills.
export async function resolveYouTubeThumbnail(videoId: string, fetcher: FetchLike): Promise<string> {
  const max = youtubeThumbnailUrl(videoId, 'maxresdefault');
  if (!max) return '';
  try {
    const response = await fetcher(max, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(1750) });
    if (response.ok && /^image\/jpeg(?:;|$)/i.test(response.headers.get('content-type') ?? '')) return max;
  } catch {
    // A failed thumbnail probe must not block delivery.
  }
  return youtubeThumbnailUrl(videoId, 'mqdefault');
}
