import type { YouTubeUploadOption } from '../../shared/types';
import type { FetchLike } from './discord-api';
import { safeFetchBounded } from './media-safety';
import { parseYouTubeAtomNotification, type NormalizedSocialEvent } from './social-providers';

export async function getYouTubeRecentUploads(channelId: string, fetcher: FetchLike, timeoutMs = 5000): Promise<YouTubeUploadOption[] | null> {
  if (!/^UC[A-Za-z0-9_-]{22}$/.test(channelId)) return null;
  const result = await safeFetchBounded('https://www.youtube.com/feeds/videos.xml?channel_id=' + channelId, {
    allowHttp: false, maxBytes: 192 * 1024, timeoutMs, maxRedirects: 0,
    headers: { Accept: 'application/atom+xml, application/xml, text/xml' }, fetcher,
  });
  if (!result.ok) return null;
  const xml = new TextDecoder().decode(result.bytes);
  if (!/<feed(?:\s|>)/i.test(xml)) return null;
  const entries = new Map<string, YouTubeUploadOption>();
  for (const entry of xml.matchAll(/<entry(?:\s[^>]*)?>[\s\S]*?<\/entry>/gi)) {
    const parsed = parseYouTubeAtomNotification(entry[0]);
    if (!parsed || parsed.channelId !== channelId || !/^[A-Za-z0-9_-]{11}$/.test(parsed.videoId)) continue;
    if (!entries.has(parsed.videoId)) entries.set(parsed.videoId, {
      id: parsed.videoId, title: parsed.title.slice(0, 250), authorName: parsed.authorName.slice(0, 120),
      url: 'https://www.youtube.com/watch?v=' + parsed.videoId,
      thumbnailUrl: parsed.thumbnailUrl, publishedAt: parsed.publishedAt,
    });
    if (entries.size >= 25) break;
  }
  return [...entries.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

export function eventForPastYouTubeUpload(video: YouTubeUploadOption, channelId: string, handle: string): NormalizedSocialEvent {
  return {
    provider: 'youtube', externalSourceId: channelId, sourceHandle: handle, externalEventId: video.id,
    dedupeKey: 'youtube:upload:' + video.id, eventType: 'upload', title: video.title,
    summary: 'Upload by ' + video.authorName, category: 'YouTube Upload', authorName: video.authorName,
    authorAvatarUrl: '', url: video.url, thumbnailUrl: video.thumbnailUrl, imageUrl: '', occurredAt: video.publishedAt,
  };
}
