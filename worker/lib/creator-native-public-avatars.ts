import type { FetchLike } from './discord-api';

type Platform = 'X' | 'Snapchat' | 'Twitch' | 'Kick';
const MAX_PROFILE_BYTES = 384 * 1024;
const PARSE_INTERVAL = 16 * 1024;
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

function parseUrl(value: string | null | undefined, base?: URL): URL | null {
  if (!value) return null;
  try {
    return new URL(value.replace(/&(?:amp|#0*38|#x0*26);/gi, '&'), base);
  } catch {
    return null;
  }
}

function publicHandle(platform: Platform, url: URL): string | null {
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return null;
  if (platform === 'X') {
    if (!['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'].includes(url.hostname)) return null;
    return url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/)?.[1]?.toLowerCase() ?? null;
  }
  if (platform === 'Twitch' || platform === 'Kick') {
    const hosts = platform === 'Twitch' ? ['www.twitch.tv', 'twitch.tv'] : ['kick.com', 'www.kick.com'];
    if (!hosts.includes(url.hostname)) return null;
    return url.pathname.match(/^\/([A-Za-z0-9_]{1,32})\/?$/)?.[1]?.toLowerCase() ?? null;
  }
  if (!['snapchat.com', 'www.snapchat.com'].includes(url.hostname)) return null;
  return url.pathname.match(/^\/(?:@|add\/)([A-Za-z][A-Za-z0-9_.-]{2,14})\/?$/)?.[1]?.toLowerCase() ?? null;
}

function publicProfile(platform: Platform, handle: string): URL {
  const base = {
    X: 'https://x.com/', Snapchat: 'https://www.snapchat.com/@',
    Twitch: 'https://www.twitch.tv/', Kick: 'https://kick.com/',
  }[platform];
  return new URL(base + handle);
}

function attributes(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  for (const match of tag.matchAll(/([A-Za-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const key = match[1]?.toLowerCase();
    if (key && !attrs.has(key)) attrs.set(key, match[2] ?? match[3] ?? '');
  }
  return attrs;
}

function isPublicImage(url: URL | null, hostname: string): url is URL {
  return Boolean(url && url.protocol === 'https:' && url.hostname === hostname &&
    !url.port && !url.username && !url.password && !url.hash && !url.search);
}

function isNativeAvatar(platform: Exclude<Platform, 'Snapchat'>, url: URL | null): url is URL {
  if (platform === 'X') return isPublicImage(url, 'pbs.twimg.com') &&
    /^\/profile_images\/\d+\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(url.pathname);
  if (platform === 'Twitch') return isPublicImage(url, 'static-cdn.jtvnw.net') &&
    /^\/jtv_user_pictures\/[a-z0-9-]{20,100}-profile_image-[1-9]\d{1,3}x[1-9]\d{1,3}\.(?:jpe?g|png|webp)$/i.test(url.pathname);
  return isPublicImage(url, 'files.kick.com') &&
    /^\/images\/user\/[1-9]\d{0,19}\/profile_image\/conversion\/[a-f0-9-]{36}-fullsize\.webp$/i.test(url.pathname);
}

function readMetadata(head: string, platform: Platform, expectedHandle: string): { image: URL | null } | null {
  let verified = false;
  let verifiedOg = false;
  let image: URL | null = null;
  const tags = /<!--[\s\S]*?(?:-->|$)|<(script|style|title|noscript|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<(meta|link)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  for (const match of head.matchAll(tags)) {
    const name = match[2]?.toLowerCase();
    if (!name) continue;
    const attrs = attributes(match[0]);
    const property = attrs.get('property')?.toLowerCase();
    if ((name === 'meta' && property === 'og:url') ||
        (name === 'link' && attrs.get('rel')?.toLowerCase() === 'canonical')) {
      const identity = parseUrl(attrs.get(name === 'meta' ? 'content' : 'href'));
      if (!identity || publicHandle(platform, identity) !== expectedHandle) return null;
      verified = true;
      if (property === 'og:url') verifiedOg = true;
    } else if (platform !== 'Snapchat' && name === 'meta' && property === 'og:image') {
      const candidate = parseUrl(attrs.get('content'));
      if (!isNativeAvatar(platform, candidate) || (image && image.href !== candidate.href)) return null;
      image = candidate;
    }
  }
  return verified && (platform === 'X' || verifiedOg) ? { image } : null;
}

function readSnapAvatar(body: string): URL | null {
  const tags = /<!--[\s\S]*?(?:-->|$)|<(script|style|noscript|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<(img)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  for (const match of body.matchAll(tags)) {
    if (!match[2]) continue;
    const attrs = attributes(match[0]);
    const classes = attrs.get('class')?.split(/\s+/) ?? [];
    if (!classes.some((name) => /^profile-header-module[A-Za-z0-9_-]*__avatar$/.test(name))) continue;
    const avatar = parseUrl(attrs.get('src'));
    if (isPublicImage(avatar, 'cf-st.sc-cdn.net') &&
        /^\/aps\/bolt\/[A-Za-z0-9_-]{16,512}\._RS0,90_FMjpeg$/.test(avatar.pathname)) {
      // The same native profile photo has a sharper rendition on Snap's image CDN.
      avatar.pathname = avatar.pathname.replace('._RS0,90_FMjpeg', '._RS0,360_FMjpeg');
      return avatar;
    }
  }
  return null;
}

async function readPublicAvatar(
  response: Response,
  platform: Platform,
  expectedHandle: string,
): Promise<URL | null> {
  if (!response.body) return null;
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let received = 0;
  let nextParseAt = 0;
  let headEnd = -1;
  let snapAvatar: URL | null = null;
  let html = '';
  try {
    while (received < MAX_PROFILE_BYTES) {
      const { done, value } = await reader.read();
      if (!done) {
        const bounded = value.subarray(0, MAX_PROFILE_BYTES - received);
        received += bounded.byteLength;
        html += decoder.decode(bounded, { stream: true });
      }
      if (done || received >= nextParseAt || received === MAX_PROFILE_BYTES) {
        nextParseAt = received + PARSE_INTERVAL;
        if (headEnd < 0) {
          const headClose = /<\/head\s*>/i.exec(html);
          if (headClose) {
            const headOpen = /<head(?:\s[^>]*?)?>/i.exec(html);
            if (!headOpen || headOpen.index >= headClose.index) return null;
            if (platform !== 'Snapchat') {
              return readMetadata(html.slice(headOpen.index + headOpen[0].length, headClose.index),
                platform, expectedHandle)?.image ?? null;
            }
            headEnd = headClose.index + headClose[0].length;
          }
        }
        if (headEnd >= 0 && platform === 'Snapchat') {
          // Snapchat's streamed page can place the identity tags after the profile header.
          snapAvatar ??= readSnapAvatar(html.slice(headEnd));
          if (snapAvatar && html.includes('og:url') && readMetadata(html, platform, expectedHandle)) return snapAvatar;
        }
      }
      if (done) break;
    }
    return null;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

export async function fetchNativePublicAvatar(
  platform: Platform,
  profile: URL,
  fetcher: FetchLike,
  signal: AbortSignal,
): Promise<URL | null> {
  const handle = publicHandle(platform, profile);
  if (!handle) return null;
  const target = publicProfile(platform, handle);
  const init: RequestInit = { redirect: 'manual', signal, headers: { Accept: 'text/html' } };
  let response = await fetcher(target, init);
  if (REDIRECT_STATUS.has(response.status)) {
    const next = parseUrl(response.headers.get('Location'), target);
    void response.body?.cancel().catch(() => undefined);
    if (!next || next.href === target.href || next.origin !== target.origin ||
        next.search || publicHandle(platform, next) !== handle) return null;
    response = await fetcher(next, init);
  }
  if (response.status !== 200 || response.redirected ||
      !/^text\/html(?:\s*;|$)/i.test(response.headers.get('Content-Type') ?? '')) {
    void response.body?.cancel().catch(() => undefined);
    return null;
  }
  return readPublicAvatar(response, platform, handle);
}
