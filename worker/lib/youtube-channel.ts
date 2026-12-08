import type { FetchLike } from './discord-api';

const YOUTUBE_ORIGIN = 'https://www.youtube.com';
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const HOST = /^(?:www\.|m\.)?youtube\.com$/i;
const NAME = /^[\p{L}\p{N}\p{M}._\u00b7-]{1,100}$/u;
const RESERVED = new Set(['watch', 'shorts', 'live', 'playlist', 'results', 'feed', 'redirect', 'embed', 'clip', 'account', 'signin', 'channel', 'user', 'c']);
const TABS = new Set(['featured', 'videos', 'shorts', 'streams', 'playlists', 'community', 'posts', 'about', 'releases', 'live', 'channels']);
const MAX_HTML_BYTES = 2 * 1024 * 1024;

type ChannelIdentity = { id: string; title?: string; avatarUrl?: string };

export function safeYouTubeChannelAvatar(input: unknown): string | undefined {
  if (typeof input !== 'string' || input.length > 500) return;
  try {
    const url = new URL(input.replaceAll('&amp;', '&'));
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !['yt3.googleusercontent.com', 'yt3.ggpht.com'].includes(url.hostname) ||
        !/^\/(?:ytc\/)?[A-Za-z0-9_-]{16,}(?:=[A-Za-z0-9_-]+)?$/.test(url.pathname) || url.search || url.hash) return;
    // Channel OG images can be 900px. Request a small square for the dashboard.
    url.pathname = url.pathname.replace(/=.*$/, '') + '=s96-c-k-c0x00ffffff-no-rj';
    return url.toString();
  } catch { return; }
}

type ChannelReference = { id: string } | { path: string; fallback?: string; display: string };

function parseChannelPath(pathname: string): ChannelReference | null {
  let segments: string[];
  try { segments = pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { return null; }
  const [first, second] = segments;
  if (!first) return null;
  if (first === 'channel' || first === 'user' || first === 'c') {
    if (segments.length > 3 || (segments.length === 3 && !TABS.has(segments[2]))) return null;
    if (first === 'channel') return CHANNEL_ID.test(second ?? '') ? { id: second } : null;
    if (!second || !NAME.test(second)) return null;
    return { path: '/' + first + '/' + encodeURIComponent(second), display: second };
  }
  if (segments.length > 2 || (segments.length === 2 && !TABS.has(second))) return null;
  const name = first.startsWith('@') ? first.slice(1) : first;
  if (!NAME.test(name) || (!first.startsWith('@') && RESERVED.has(name.toLowerCase()))) return null;
  const encoded = encodeURIComponent(name);
  return first.startsWith('@')
    ? { path: '/@' + encoded, display: first }
    : { path: '/' + encoded, fallback: '/@' + encoded, display: name };
}

function parseYouTubeReference(value: string): ChannelReference | null {
  const input = value.trim();
  if (!input || input.length > 500) return null;
  if (CHANNEL_ID.test(input)) return { id: input };
  if (NAME.test(input) || (input.startsWith('@') && NAME.test(input.slice(1)))) {
    return parseChannelPath('/' + input);
  }
  try {
    const url = new URL(/^(?:www\.|m\.)?youtube\.com\//i.test(input) ? 'https://' + input : input);
    if (!HOST.test(url.hostname) || !/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return null;
    return parseChannelPath(url.pathname);
  } catch { return null; }
}

function readAttr(tag: string, attribute: string): string | undefined {
  const match = new RegExp('\\s' + attribute + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

function channelIdFromMetadata(urlText: string, feed: boolean): string | undefined {
  try {
    const url = new URL(urlText);
    if (!HOST.test(url.hostname) || url.protocol !== 'https:' || url.port || url.username || url.password) return;
    const id = feed
      ? (url.pathname === '/xml/feeds/videos.xml' ? url.searchParams.get('channel_id') : null)
      : /^\/channel\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    return id && CHANNEL_ID.test(id) ? id : undefined;
  } catch { return; }
}

function channelFromMarkup(head: string): ChannelIdentity | null {
  // Read page identity only. Recommendation, featured channel and video IDs are not channel identity.
  let title: string | undefined;
  let avatarUrl: string | undefined;
  const identity = new Set<string>();
  const withoutScripts = head.replace(/<(?:script|style)\b[\s\S]*?<\/(?:script|style)\s*>/gi, '');
  for (const match of withoutScripts.matchAll(/<(link|meta)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const tag = match[0];
    if (match[1].toLowerCase() === 'link') {
      const rel = readAttr(tag, 'rel')?.toLowerCase();
      const href = readAttr(tag, 'href');
      if (href && (rel === 'canonical' || rel === 'alternate')) {
        const id = channelIdFromMetadata(href, rel === 'alternate');
        if (id) identity.add(id);
      }
    } else if (readAttr(tag, 'property')?.toLowerCase() === 'og:image') {
      avatarUrl ??= safeYouTubeChannelAvatar(readAttr(tag, 'content'));
    } else if (readAttr(tag, 'property')?.toLowerCase() === 'og:title') {
      title = readAttr(tag, 'content')?.replace(/&(?:amp|quot|#39|lt|gt);/g, (entity) =>
        ({ '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' }[entity] ?? entity)).trim().slice(0, 120);
    }
  }
  return identity.size === 1 ? { id: [...identity][0], title, avatarUrl } : null;
}

async function readIdentityMarkup(response: Response) {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let head = '', tail = '', length = 0;
  let identity: ChannelIdentity | null = null;
  let identityBytes = 0;
  try {
    while (length < MAX_HTML_BYTES) {
      const next = await reader.read();
      if (next.done) break;
      const bytes = next.value.subarray(0, MAX_HTML_BYTES - length);
      length += bytes.byteLength;
      const chunk = decoder.decode(bytes, { stream: true });
      const nearby = tail + chunk;
      tail = nearby.slice(-512);
      head += chunk;
      // YouTube sometimes puts metadata past its initial scripts. Scan only
      // this chunk (and its boundary) for new tags; don't repeatedly scan the page.
      if (nearby.includes('og:title') || nearby.includes('og:image')) {
        const found = channelFromMarkup(head);
        if (found?.avatarUrl) return found;
        if (found && !identity) { identity = found; identityBytes = length; }
      }
      if (identity && length - identityBytes >= 24 * 1024) return channelFromMarkup(head);
    }
    return channelFromMarkup(head);
  } catch (error) {
    if (identity) return identity;
    throw error;
  } finally { void reader.cancel().catch(() => undefined); }
}

async function lookupChannel(path: string, fetcher: FetchLike, signal: AbortSignal, followCanonicalRedirect = false): Promise<ChannelIdentity | null> {
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await fetcher(YOUTUBE_ORIGIN + path, {
      redirect: 'manual', headers: { Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.8' }, signal,
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      void response.body?.cancel().catch(() => undefined);
      const location = response.headers.get('location');
      if (!location) return null;
      const url = new URL(location, YOUTUBE_ORIGIN + path);
      if (url.protocol !== 'https:' || !HOST.test(url.hostname) || url.port || url.username || url.password) return null;
      const ref = parseChannelPath(url.pathname);
      if (!ref) return null;
      if ('id' in ref && !followCanonicalRedirect) return { id: ref.id };
      path = 'id' in ref ? '/channel/' + ref.id : ref.path;
      continue;
    }
    if (!response.ok || !/^text\/html\b/i.test(response.headers.get('content-type') ?? '')) {
      void response.body?.cancel().catch(() => undefined);
      if (response.status === 429 || response.status >= 500) throw new Error('YouTube temporarily unavailable');
      return null;
    }
    return readIdentityMarkup(response);
  }
  return null;
}

export async function fetchYouTubeChannelAvatar(channelId: string, fetcher: FetchLike): Promise<string | undefined> {
  if (!CHANNEL_ID.test(channelId)) return;
  try {
    const match = await lookupChannel('/channel/' + channelId, fetcher, AbortSignal.timeout(2300), true);
    return match?.id === channelId ? match.avatarUrl : undefined;
  } catch { return; }
}

export async function resolveYouTubeChannel(input: string, fetcher: FetchLike = fetch) {
  const ref = parseYouTubeReference(input);
  if (!ref) return { ok: false as const, error: 'Enter a YouTube channel link or @handle, not a video or playlist.' };
  let match: ChannelIdentity | null;
  try {
    const signal = AbortSignal.timeout(6500);
    match = 'id' in ref ? { id: ref.id } : await lookupChannel(ref.path, fetcher, signal);
    if (!match && 'fallback' in ref && ref.fallback) match = await lookupChannel(ref.fallback, fetcher, signal);
  } catch {
    return { ok: false as const, error: 'YouTube couldn’t verify the channel right now. Try saving again in a moment.', retryable: true };
  }
  if (!match) return { ok: false as const, error: 'Couldn’t find that YouTube channel. Check the @handle or copy the link from the channel’s home page.' };
  const handle = 'display' in ref ? ref.display : match.id;
  return {
    ok: true as const, externalId: match.id, handle,
    displayName: match.title || handle,
    avatarUrl: match.avatarUrl,
    canonicalUrl: YOUTUBE_ORIGIN + '/channel/' + match.id,
  };
}
