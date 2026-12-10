import { AdapterError, type ApiErrorCode } from './data-adapter';

export async function parseError(response: Response): Promise<AdapterError> {
  try {
    const payload = (await response.json()) as { error?: string; code?: string };
    const code = (payload.code as ApiErrorCode) ?? 'UNKNOWN';
    const browser = (globalThis as { window?: { location: { origin: string }; dispatchEvent(event: Event): boolean } }).window;
    if (browser && response.url
      && (code === 'BOT_ADMINISTRATOR_REQUIRED' || code === 'BOT_PERMISSIONS_UNVERIFIED')) {
      const url = new URL(response.url);
      const scope = /^\/api\/guilds\/(\d{17,20})\//.exec(url.pathname);
      if (scope && url.origin === browser.location.origin) {
        browser.dispatchEvent(new CustomEvent('intendant:server-permissions', { detail: scope[1] }));
      }
    }
    return new AdapterError(
      response.status,
      code,
      payload.error ?? `Request failed with HTTP ${response.status}`,
    );
  } catch {
    return new AdapterError(
      response.status,
      'UNKNOWN',
      `Request failed with HTTP ${response.status}`,
    );
  }
}

export async function readGuildWithRetry<T>(
  path: string, read: (response: Response) => Promise<T>, fetcher: typeof fetch = fetch,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let result: Response;
    try {
      const init = { cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'application/json' } } as const;
      result = await fetcher(path, init);
    } catch (error) {
      if (attempt !== 0) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 330));
      continue;
    }
    if (result.ok) return read(result);
    const hint = result.headers.get('retry-after');
    const retryAfterMs = hint === null ? 400 : Number(hint) * 1000;
    const error = await parseError(result);
    const retryable = result.status === 503 &&
      ['DISCORD_AUTHORITY_UNAVAILABLE', 'DISCORD_API_UNAVAILABLE', 'DISCORD_SERVER_LOOKUP_UNAVAILABLE'].includes(error.code);
    if (attempt !== 0 || !retryable || !Number.isFinite(retryAfterMs) || retryAfterMs < 0 || retryAfterMs > 15000) throw error;
    await new Promise<void>((resolve) => setTimeout(resolve, Math.max(100, retryAfterMs)));
  }
}

