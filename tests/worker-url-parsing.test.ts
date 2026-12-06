import { describe, expect, it, vi } from 'vitest';
import { createWorkerHandler } from '../worker/index';
import type { Env } from '../worker/types';

const guild = '100000000000000001';
const origin = 'https://fixture.example';

describe('Worker URL parsing', () => {
  it.each([
    ['/api/media/public/%/asset-token', 'GET'],
    ['/api/guilds/' + guild + '/embeds/templates/%ZZ', 'PATCH'],
    ['/api/guilds/' + guild + '/social/deliveries/%C3/message', 'GET'],
    ['/api/guilds/' + guild + '/issues/%/acknowledge', 'POST'],
  ])('rejects malformed encoding on %s before route work', async (path, method) => {
    const fetcher = vi.fn();
    const env = { DB: { prepare: vi.fn() }, ASSETS: { fetch: vi.fn() } } as unknown as Env;
    const result = await createWorkerHandler({ fetcher }).fetch(new Request(origin + path, { method }), env);
    expect(result.status).toBe(400);
    expect(await result.json()).toMatchObject({ code: 'INVALID_PATH_ENCODING' });
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(env.DB.prepare).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('leaves well-formed escaping and query strings subject to normal routing', async () => {
    const handler = createWorkerHandler({ fetcher: vi.fn() });
    const result = await handler.fetch(
      new Request(origin + '/api/guilds/' + guild + '/social/deliveries/item%2Ftest/message?sample=%'),
      {} as Env,
    );
    expect(result.status).toBe(401);
  });
});
