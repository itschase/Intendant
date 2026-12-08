import type { FetchLike } from './discord-api';

const mediaLimit = 3 * 1024 * 1024;

function allowlistedArtwork(raw: string): URL | null {
  if (!raw || raw.length > 500) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return null;
    if (/^(?:i[1-4]?\.ytimg\.com|img\.youtube\.com)$/.test(url.hostname)) {
      return !url.search && /^\/vi\/[A-Za-z0-9_-]{11}\/(?:[0-3]|default|mqdefault|hqdefault|sddefault|maxresdefault|hq720|hq720_2)\.jpg$/.test(url.pathname) ? url : null;
    }
    if (/^(?:static-cdn|clips-media-assets[0-9]?)\.jtvnw\.net$/.test(url.hostname)) {
      return !url.search && /\.(?:jpg|jpeg|png|webp|gif)$/i.test(url.pathname) ? url : null;
    }
    if (/(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) {
      return ![...url.searchParams.keys()].some(key => /token|authorization|bearer/i.test(key)) &&
        /\.(?:jpg|jpeg|png|webp)$/i.test(url.pathname) ? url : null;
    }
  } catch { /* Do not fetch a user-supplied arbitrary URL. */ }
  return null;
}

function matchesImage(type: string, bytes: Uint8Array) {
  const starts = (signature: number[], offset = 0) => signature.every((b, i) => bytes[offset + i] === b);
  return bytes.length >= 12 && (
    (type === 'image/jpeg' && starts([0xff, 0xd8, 0xff]))
    || (type === 'image/png' && starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    || (type === 'image/webp' && starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8))
    || (type === 'image/gif' && starts([0x47, 0x49, 0x46, 0x38]))
  );
}

/** Authenticated callers only. Bounded provider artwork, never an open image relay. */
export async function readCreatorArtworkSource(raw: string, fetcher: FetchLike): Promise<Response | null> {
  const url = allowlistedArtwork(raw);
  if (!url) return null;
  try {
    const upstream = await fetcher(url.href, {
      method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(5000),
      headers: { Accept: 'image/jpeg,image/png,image/webp,image/gif' },
    });
    const type = upstream.headers.get('Content-Type')?.split(';')[0].toLowerCase() ?? '';
    const size = Number(upstream.headers.get('Content-Length'));
    if (upstream.status !== 200 || !upstream.body || size > mediaLimit ||
        !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(type)) {
      void upstream.body?.cancel().catch(() => undefined);
      return null;
    }
    const reader = upstream.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.length;
        if (length > mediaLimit) return null;
        chunks.push(part.value);
      }
    } finally { void reader.cancel().catch(() => undefined); }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    if (!matchesImage(type, bytes)) return null;
    return new Response(bytes, {
      headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch { return null; }
}
