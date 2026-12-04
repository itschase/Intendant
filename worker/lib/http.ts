import type { Env } from '../types';
import { constantTimeEqual, sha256Hex } from './crypto';

export function isConfiguredValue(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('REPLACE_WITH_')) return false;
  return true;
}

export function isOAuthConfigured(env: Env): boolean {
  return (
    isConfiguredValue(env.DISCORD_CLIENT_ID) &&
    isConfiguredValue(env.DISCORD_CLIENT_SECRET) &&
    isConfiguredValue(env.DISCORD_REDIRECT_URI) &&
    isConfiguredValue(env.SESSION_SECRET) &&
    isConfiguredValue(env.TOKEN_ENCRYPTION_KEY)
  );
}

export function isInteractionsConfigured(env: Env): boolean {
  return isConfiguredValue(env.DISCORD_PUBLIC_KEY);
}

export function jsonResponse(
  data: unknown,
  init: ResponseInit = {},
): Response {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json; charset=utf-8');
  }
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'no-store');
  }
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(JSON.stringify(data), {
    ...init,
    headers,
  });
}

export function errorResponse(
  status: number,
  error: string,
  code: string,
): Response {
  return jsonResponse({ error, code }, { status });
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const name = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (name) {
      try {
        result[name] = decodeURIComponent(val);
      } catch {
        result[name] = val;
      }
    }
  }
  return result;
}

export function isHttpsRequest(request: Request, env: Env): boolean {
  const url = new URL(request.url);
  if (url.protocol === 'https:') return true;
  if (request.headers.get('x-forwarded-proto') === 'https') return true;
  if (env.APP_ORIGIN?.startsWith('https://')) return true;
  return false;
}

export function buildCookie(
  name: string,
  value: string,
  options: {
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: 'Lax' | 'Strict' | 'None';
    path?: string;
    maxAge?: number;
  },
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path ?? '/'}`);
  parts.push(`SameSite=${options.sameSite ?? 'Lax'}`);
  if (options.httpOnly !== false) {
    parts.push('HttpOnly');
  }
  if (options.secure) {
    parts.push('Secure');
  }
  if (typeof options.maxAge === 'number') {
    parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  }
  return parts.join('; ');
}

export function verifySameOrigin(request: Request, env: Env): boolean {
  const requestOrigin = new URL(request.url).origin;
  const configuredOrigin = isConfiguredValue(env.APP_ORIGIN)
    ? new URL(env.APP_ORIGIN).origin
    : requestOrigin;

  const originHeader = request.headers.get('origin');
  if (originHeader) {
    try {
      const parsed = new URL(originHeader).origin;
      return parsed === requestOrigin || parsed === configuredOrigin;
    } catch {
      return false;
    }
  }

  const refererHeader = request.headers.get('referer');
  if (refererHeader) {
    try {
      const parsed = new URL(refererHeader).origin;
      return parsed === requestOrigin || parsed === configuredOrigin;
    } catch {
      return false;
    }
  }

  return false;
}

export async function verifyCsrfHeader(
  request: Request,
  expectedCsrfHash: string,
): Promise<boolean> {
  const token = request.headers.get('x-csrf-token');
  if (!token || token.length < 16) return false;
  const actualHash = await sha256Hex(token);
  return constantTimeEqual(actualHash, expectedCsrfHash);
}

export function isValidSnowflake(value: string): boolean {
  return /^\d{17,20}$/.test(value);
}
