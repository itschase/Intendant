
import type { FetchLike } from './discord-api';

const VARIANT = /^https:\/\/i(?:[1-4])?\.ytimg\.com\/vi\/([A-Za-z0-9_-]{11})\/(?:mqdefault|hqdefault|sddefault|maxresdefault)\.jpg$/;

export function youtubeVideoIdFromThumbnail(url: string): string | undefined {
  return VARIANT.exec(url)?.[1];
}

export function youtubeThumbnailUrl(videoId: string, size: 'mqdefault' | 'maxresdefault'): string {
  return /^[A-Za-z0-9_-]{11}$/.test(videoId) ? `https://i.ytimg.com/vi/${videoId}/${size}.jpg` : '';
}

// Only probe YouTube's fixed CDN path; its 404 placeholder is itself a JPEG.
export async function resolveYouTubeThumbnail(videoId: string, fetcher: FetchLike): Promise<string> {
  const max = youtubeThumbnailUrl(videoId, 'maxresdefault');
  if (!max) return '';
  try {
    const response = await fetcher(max, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(1750) });
    if (response.ok && /^image\/jpeg(?:;|$)/i.test(response.headers.get('content-type') ?? '')) return max;
  } catch {
    // A failed thumbnail probe must not block the Discord alert.
  }
  return youtubeThumbnailUrl(videoId, 'mqdefault');
}
