import type { FetchLike } from './discord-api';

const FACEBOOK_ORIGIN = 'https://www.facebook.com';
const MAX_HTML_HEAD_BYTES = 384 * 1024;
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

function profileId(url: URL): string | null {
  if (url.origin !== FACEBOOK_ORIGIN || url.username || url.password || url.hash) return null;
  if (url.pathname === '/profile.php') {
    const ids = url.searchParams.getAll('id');
    const id = ids[0];
    return ids.length === 1 && id && /^[1-9]\d{4,24}$/.test(id) ? id : null;
  }
  return url.pathname.match(/^\/people\/[A-Za-z0-9_.%-]{1,60}\/([1-9]\d{4,24})\/?$/)?.[1]
    ?? url.pathname.match(/^\/p\/[A-Za-z0-9_.%-]{1,60}-([1-9]\d{4,24})\/?$/)?.[1]
    ?? null;
}

function tryUrl(value: string | null, base?: URL): URL | null {
  if (!value) return null;
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

function decodeAttribute(value: string): string {
  return value.replace(/&(?:amp|#0*38|#x0*26);/gi, '&');
}

function parseAttributes(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  for (const match of tag.matchAll(/([A-Za-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const key = match[1]?.toLowerCase();
    if (key && !attrs.has(key)) attrs.set(key, decodeAttribute(match[2] ?? match[3] ?? ''));
  }
  return attrs;
}

async function readHead(response: Response): Promise<string | null> {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let html = '';
  let searchFrom = 0;
  try {
    while (bytes < MAX_HTML_HEAD_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      const bounded = value.subarray(0, MAX_HTML_HEAD_BYTES - bytes);
      bytes += bounded.byteLength;
      html += decoder.decode(bounded, { stream: true });
      const found = html.slice(searchFrom).toLowerCase().indexOf('</head>');
      const end = found < 0 ? -1 : searchFrom + found;
      if (end !== -1) {
        const headStart = /<head(?:\s[^>]*?)?>/i.exec(html);
        return headStart && headStart.index < end
          ? html.slice(headStart.index + headStart[0].length, end)
          : null;
      }
      searchFrom = Math.max(0, html.length - 6);
    }
    return null;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

function parseFacebookPublicAvatar(head: string, expectedId: string): URL | null {
  let verifiedIdentity = false;
  let image: URL | null = null;
  // Ignore lookalike markup inside raw-text elements or HTML comments.
  const tags = /<!--[\s\S]*?-->|<(script|style|title|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>|<(meta|link)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  for (const match of head.matchAll(tags)) {
    const tagName = match[2]?.toLowerCase();
    if (!tagName) continue;
    const attrs = parseAttributes(match[0]);
    const property = attrs.get('property')?.toLowerCase();
    if ((tagName === 'link' && attrs.get('rel')?.toLowerCase() === 'canonical') ||
        (tagName === 'meta' && property === 'og:url')) {
      const identity = tryUrl(attrs.get(tagName === 'link' ? 'href' : 'content') ?? null);
      if (!identity || profileId(identity) !== expectedId) return null;
      verifiedIdentity = true;
    } else if (tagName === 'meta' && property === 'og:image') {
      const candidate = tryUrl(attrs.get('content') ?? null);
      if (!candidate || (image && image.href !== candidate.href)) return null;
      image = candidate;
    }
  }
  if (!verifiedIdentity || !image || image.protocol !== 'https:' ||
      image.port || image.username || image.password || image.hash ||
      !/^scontent(?:-[a-z0-9-]+)?(?:\.[a-z0-9-]+)*\.fbcdn\.net$/i.test(image.hostname) ||
      !/^\/v\/t39\.30808-1\/[0-9_]+_n\.(?:jpe?g|png|webp)$/i.test(image.pathname)) return null;
  return image;
}

export async function fetchFacebookPublicAvatar(
  profile: URL,
  fetcher: FetchLike,
  signal: AbortSignal,
): Promise<URL | null> {
  const id = profileId(profile);
  if (!id) return null;
  // Do not forward tracking parameters or a supplied referrer when requesting the public page.
  let target = new URL(profile.pathname, FACEBOOK_ORIGIN);
  if (profile.pathname === '/profile.php') target.searchParams.set('id', id);
  const init: RequestInit = { redirect: 'manual', signal, headers: { Accept: 'text/html' } };
  let response = await fetcher(target, init);
  if (REDIRECT_STATUS.has(response.status)) {
    const next = tryUrl(response.headers.get('Location'), target);
    void response.body?.cancel().catch(() => undefined);
    if (!next || next.href === target.href || profileId(next) !== id) return null;
    target = new URL(next.pathname, FACEBOOK_ORIGIN);
    if (target.pathname === '/profile.php') target.searchParams.set('id', id);
    response = await fetcher(target, init);
  }
  if (response.status !== 200 || !/^text\/html(?:\s*;|$)/i.test(response.headers.get('Content-Type') ?? '') ||
      response.redirected) {
    void response.body?.cancel().catch(() => undefined);
    return null;
  }
  const head = await readHead(response);
  // Storage verifies MIME, dimensions and bounded bytes on its single CDN download.
  return head ? parseFacebookPublicAvatar(head, id) : null;
}
