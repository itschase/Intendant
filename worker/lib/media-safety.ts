import type { FetchLike } from './discord-api';

const MAX_UPLOAD_BYTES = 512 * 1024; // 512 KB bound for D1-backed guild assets & feeds
const MAX_REDIRECTS = 3;

function isPrivateOrDisallowedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.startsWith('::ffff:') ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }

  // Block integer/octal/hex IPv4 obfuscations (e.g., 2130706433, 0x7f000001, 0177.0.0.1)
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    ) {
      return true;
    }
  }

  // Dotted non-decimal segments
  if (host.split('.').every((seg) => /^0x[0-9a-f]+$/i.test(seg) || /^0[0-7]+$/.test(seg))) {
    return true;
  }

  return false;
}

export function validateOutboundUrl(
  rawUrl: string,
  options: { allowHttp?: boolean; blockSvg?: boolean } = {},
): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) {
    return { ok: false, error: 'URL is empty or exceeds maximum allowed length.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }

  const allowedProtocols = options.allowHttp ? ['https:', 'http:'] : ['https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    return {
      ok: false,
      error: options.allowHttp
        ? 'URL must use http:// or https://.'
        : 'URL must use https://.',
    };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded credentials in URLs are not permitted.' };
  }

  if (isPrivateOrDisallowedHostname(parsed.hostname)) {
    return {
      ok: false,
      error: 'Localhost, private network, link-local, and metadata IP destinations are blocked.',
    };
  }

  if (options.blockSvg && /\.svg(?:$|\?)/i.test(parsed.pathname)) {
    return { ok: false, error: 'SVG images are blocked for security. Use PNG, WebP, JPG, or GIF.' };
  }

  return { ok: true, url: parsed };
}

export async function safeFetchBounded(
  rawUrl: string,
  options: {
    allowHttp?: boolean;
    maxBytes?: number;
    timeoutMs?: number;
    maxRedirects?: number;
    headers?: Record<string, string>;
    fetcher?: FetchLike;
  } = {},
): Promise<
  | {
      ok: true;
      status: number;
      finalUrl: string;
      headers: Headers;
      bytes: Uint8Array;
    }
  | { ok: false; status: number; error: string }
> {
  const fetcher = options.fetcher ?? fetch;
  const maxBytes = options.maxBytes ?? MAX_UPLOAD_BYTES;
  const timeoutMs = options.timeoutMs ?? 5000;

  const maxRedirects = Math.min(options.maxRedirects ?? MAX_REDIRECTS, MAX_REDIRECTS);
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const checked = validateOutboundUrl(currentUrl, { allowHttp: options.allowHttp });
    if (!checked.ok) {
      return { ok: false, status: 400, error: checked.error };
    }

    let resp: Response;
    try {
      resp = await fetcher(checked.url.toString(), {
        method: 'GET',
        headers: options.headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { ok: false, status: 502, error: 'Outbound request timed out or failed.' };
    }

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        return { ok: false, status: 502, error: 'Upstream returned redirect without Location header.' };
      }
      if (hop === maxRedirects) {
        return { ok: false, status: 502, error: 'Too many HTTP redirects.' };
      }
      try {
        currentUrl = new URL(location, checked.url).toString();
      } catch {
        return { ok: false, status: 400, error: 'Invalid redirect destination.' };
      }
      continue;
    }

    const declaredLength = resp.headers.get('content-length');
    if (declaredLength && Number.parseInt(declaredLength, 10) > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Response exceeds ${Math.round(maxBytes / 1024)} KB size limit.`,
      };
    }

    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Response body exceeds ${Math.round(maxBytes / 1024)} KB size limit.`,
      };
    }

    return {
      ok: true,
      status: resp.status,
      finalUrl: checked.url.toString(),
      headers: resp.headers,
      bytes: buf,
    };
  }

  return { ok: false, status: 502, error: 'Exceeded redirect limit.' };
}

export interface InspectedImage {
  contentType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  byteSize: number;
  width: number | null;
  height: number | null;
  base64: string;
  dataUri: string;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

/** Read the VP8L header without decoding pixels. */
export function losslessWebpDimensions(bytes: Uint8Array): { width: number; height: number; hasAlpha: boolean } | null {
  if (bytes.length < 25 || bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46 ||
      bytes[8] !== 0x57 || bytes[9] !== 0x45 || bytes[10] !== 0x42 || bytes[11] !== 0x50 ||
      bytes[12] !== 0x56 || bytes[13] !== 0x50 || bytes[14] !== 0x38 || bytes[15] !== 0x4c || bytes[20] !== 0x2f ||
      (bytes[24] & 0xe0) !== 0) return null;
  return {
    width: 1 + (bytes[21] | (bytes[22] & 0x3f) << 8),
    height: 1 + ((bytes[22] >> 6) | bytes[23] << 2 | (bytes[24] & 0x0f) << 10),
    hasAlpha: (bytes[24] & 0x10) !== 0,
  };
}

function detectImageMetadata(
  bytes: Uint8Array,
): { contentType: InspectedImage['contentType']; width: number | null; height: number | null } | null {
  if (bytes.byteLength < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at 16..23
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const width = bytes.byteLength >= 24 ? readUint32BE(bytes, 16) : null;
    const height = bytes.byteLength >= 24 ? readUint32BE(bytes, 20) : null;
    return { contentType: 'image/png', width, height };
  }

  // GIF: GIF87a / GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    const width = readUint16LE(bytes, 6);
    const height = readUint16LE(bytes, 8);
    return { contentType: 'image/gif', width, height };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    let width: number | null = null;
    let height: number | null = null;
    while (offset + 4 < bytes.byteLength) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1];
      offset += 2;
      if (marker === 0xd8 || marker === 0xd9) continue;
      if (offset + 2 > bytes.byteLength) break;
      const segLen = readUint16BE(bytes, offset);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 7 <= bytes.byteLength) {
          height = readUint16BE(bytes, offset + 3);
          width = readUint16BE(bytes, offset + 5);
        }
        break;
      }
      if (segLen < 2) break;
      offset += segLen;
    }
    return { contentType: 'image/jpeg', width, height };
  }

  const lossless = losslessWebpDimensions(bytes);
  if (lossless) return { contentType: 'image/webp', width: lossless.width, height: lossless.height };

  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    let width: number | null = null;
    let height: number | null = null;
    if (bytes.byteLength >= 30 && bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38) {
      if (bytes[15] === 0x58 && bytes.byteLength >= 30) {
        // VP8X
        width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
        height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      } else if (bytes[15] === 0x20 && bytes.byteLength >= 30) {
        width = readUint16LE(bytes, 26) & 0x3fff;
        height = readUint16LE(bytes, 28) & 0x3fff;
      }
    }
    return { contentType: 'image/webp', width, height };
  }

  return null;
}

export function inspectUploadedImageData(
  rawInput: string,
  maxBytes = MAX_UPLOAD_BYTES,
): { ok: true; image: InspectedImage } | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  let b64 = trimmed;
  if (trimmed.startsWith('data:')) {
    const match = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|gif|webp));base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      return {
        ok: false,
        error: 'Only PNG, JPEG, GIF, and WEBP base64 images are accepted (SVG data URIs are blocked).',
      };
    }
    b64 = match[2];
  }

  let binary: string;
  try {
    binary = atob(b64);
  } catch {
    return { ok: false, error: 'Image payload is not valid base64.' };
  }

  if (binary.length === 0 || binary.length > maxBytes) {
    return {
      ok: false,
      error: `Image must be between 1 byte and ${Math.round(maxBytes / 1024)} KB.`,
    };
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  const meta = detectImageMetadata(bytes);
  if (!meta) {
    return {
      ok: false,
      error: 'File signature is not a valid PNG, JPEG, GIF, or WEBP image.',
    };
  }

  if (meta.width !== null && meta.height !== null && (meta.width > 4096 || meta.height > 4096)) {
    return {
      ok: false,
      error: 'Image dimensions exceed 4096x4096 pixels.',
    };
  }

  return {
    ok: true,
    image: {
      contentType: meta.contentType,
      byteSize: bytes.byteLength,
      width: meta.width,
      height: meta.height,
      base64: b64,
      dataUri: `data:${meta.contentType};base64,${b64}`,
    },
  };
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
