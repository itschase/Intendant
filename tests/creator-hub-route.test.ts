import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleCreatorHub } from '../worker/routes/creator-hub';
import type { Env } from '../worker/types';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), authorize: vi.fn(), csrf: vi.fn(), sameOrigin: vi.fn(), parent: vi.fn(),
}));
vi.mock('../worker/routes/auth', () => ({ resolveAuthenticatedSession: mocks.auth }));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: mocks.authorize }));
vi.mock('../worker/lib/embeds-store', () => ({ ensureGuildParentRow: mocks.parent }));
vi.mock('../worker/lib/http', async (importOriginal) => ({
  ...await importOriginal<typeof import('../worker/lib/http')>(),
  verifyCsrfHeader: mocks.csrf, verifySameOrigin: mocks.sameOrigin,
}));

const guildId = '123456789012345678';
const otherGuild = '223456789012345678';
const app = 'https://intendant.example.com';
const staff = '323456789012345678';
const rows = new Map<string, { version: number; hub_json: string }>();
const prepare = vi.fn((sql: string) => ({
  bind: (...values: unknown[]) => ({
    first: async () => rows.get(values[0] as string) ?? null,
    run: async () => {
      if (sql.startsWith('INSERT')) {
        const [id, hub_json] = values as [string, string];
        if (rows.has(id)) return { meta: { changes: 0 } };
        rows.set(id, { version: 1, hub_json });
      } else {
        const [hub_json, , , id, version] = values as [string, string, string, string, number];
        if (rows.get(id)?.version !== version) return { meta: { changes: 0 } };
        rows.set(id, { version: version + 1, hub_json });
      }
      return { meta: { changes: 1 } };
    },
  }),
}));
const env = { DB: { prepare } } as unknown as Env;

function call(id: string, method = 'GET', body?: unknown) {
  return handleCreatorHub(new Request(`${app}/api/guilds/${id}/creator-hub`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
  }), env, id);
}

beforeEach(() => {
  vi.resetAllMocks();
  rows.clear();
  mocks.auth.mockResolvedValue({ session: { user_id: staff } });
  mocks.authorize.mockResolvedValue({ ok: true, guild: { name: 'Synthetic', icon: null } });
  mocks.csrf.mockResolvedValue(true);
  mocks.sameOrigin.mockReturnValue(true);
});

describe('creator hub storage', () => {
  it('scopes saved presentation to its guild and rejects stale revisions', async () => {
    const hub = { title: 'Creator profile', sections: [] };
    expect(await (await call(guildId)).json()).toMatchObject({ version: 0 });
    expect(await (await call(guildId, 'PUT', { hub, version: 0 })).json()).toEqual({ hub, version: 1 });
    expect(await (await call(guildId)).json()).toEqual({ hub, version: 1 });
    expect(await (await call(otherGuild)).json()).toMatchObject({ version: 0 });
    expect((await call(guildId, 'PUT', { hub, version: 0 })).status).toBe(409);
    expect(await (await call(guildId, 'PUT', { hub, version: 1 })).json()).toMatchObject({ version: 2 });
    expect((await call(guildId, 'PUT', { hub, version: 1 })).status).toBe(409);
  });

  it('does not touch the database for denied guilds, origin/CSRF failures, or oversize bodies', async () => {
    mocks.authorize.mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 403 }) });
    expect((await call(guildId)).status).toBe(403);
    mocks.sameOrigin.mockReturnValueOnce(false);
    expect((await call(guildId, 'PUT', {})).status).toBe(403);
    mocks.csrf.mockResolvedValueOnce(false);
    expect((await call(guildId, 'PUT', {})).status).toBe(403);
    expect((await call(guildId, 'PUT', { version: 0, hub: { title: 'x'.repeat(35_000), sections: [] } })).status).toBe(400);
    expect(prepare).not.toHaveBeenCalled();
    expect(mocks.parent).not.toHaveBeenCalled();
  });
});
