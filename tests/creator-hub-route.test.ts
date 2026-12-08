import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCreatorHubDraft, type CreatorHub } from '../shared/creator-hub';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';
import { handleCreatorHub } from '../worker/routes/creator-hub';
import type { Env } from '../worker/types';

const mocks = vi.hoisted(() => ({
  refreshRead: vi.fn(), refreshSet: vi.fn(), refreshBind: vi.fn(), fetchFeed: vi.fn(), auth: vi.fn(), authorize: vi.fn(), csrf: vi.fn(), sameOrigin: vi.fn(), parent: vi.fn(), repairMedia: vi.fn(),
}));
vi.mock('../worker/lib/creator-hub-refresh', () => ({ readCreatorHubRefresh: mocks.refreshRead, setCreatorHubRefresh: mocks.refreshSet, bindCreatorHubPublication: mocks.refreshBind }));
vi.mock('../worker/lib/creator-feed-provider', async (original) => ({ ...await original<typeof import('../worker/lib/creator-feed-provider')>(), refreshCreatorFeed: mocks.fetchFeed, repairCreatorMedia: mocks.repairMedia }));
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

function call(id: string, method = 'GET', body?: unknown, bindings: Partial<Env> = {}) {
  return handleCreatorHub(new Request(`${app}/api/guilds/${id}/creator-hub`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
  }), { ...env, ...bindings }, id);
}

beforeEach(() => {
  vi.resetAllMocks();
  rows.clear();
  mocks.refreshRead.mockResolvedValue(null);
  mocks.auth.mockResolvedValue({ session: { user_id: staff } });
  mocks.authorize.mockResolvedValue({ ok: true, guild: { name: 'Synthetic', icon: null } });
  mocks.csrf.mockResolvedValue(true);
  mocks.sameOrigin.mockReturnValue(true);
});

describe('creator hub storage', () => {
  it('scopes saved presentation to its guild and rejects stale revisions', async () => {
    const hub = { title: 'Creator profile', sections: [] };
    expect(await (await call(guildId)).json()).toMatchObject({ version: 0 });
    expect(await (await call(guildId, 'PUT', { hub, version: 0 })).json()).toEqual({ hub, version: 1, refresh: null });
    expect(await (await call(guildId)).json()).toEqual({ hub, version: 1, refresh: null });
    expect(await (await call(otherGuild)).json()).toMatchObject({ version: 0 });
    expect((await call(guildId, 'PUT', { hub, version: 0 })).status).toBe(409);
    expect(await (await call(guildId, 'PUT', { hub, version: 1 })).json()).toMatchObject({ version: 2 });
    expect((await call(guildId, 'PUT', { hub, version: 1 })).status).toBe(409);
  });

  it('resolves public YouTube profiles and preserves non-automated providers as links', async () => {
    mocks.fetchFeed.mockResolvedValue({ status: 'ok', profile: { label: 'Example creator', avatarUrl: 'https://yt3.googleusercontent.com/profile.jpg' },
      posts: [{ title: 'Latest video', url: 'https://www.youtube.com/watch?v=cg8F68vxWjk', imageUrl: 'https://i.ytimg.com/vi/cg8F68vxWjk/hqdefault.jpg' }] });
    const result = await call(guildId, 'POST', { action: 'resolve', url: 'https://www.youtube.com/@ExampleCreator' });
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ section: { mode: 'automatic', platform: 'YouTube', displayName: 'Example creator', cards: [{ title: 'Latest video', imageUrl: expect.stringContaining('i.ytimg.com') }] } });
    const link = await call(guildId, 'POST', { action: 'resolve', url: 'https://www.tiktok.com/@examplecreator' });
    expect(await link.json()).toMatchObject({ section: { mode: 'links', platform: 'TikTok', cards: [] } });
    expect((await call(guildId, 'POST', { action: 'resolve', url: 'https://example.com/any-address' })).status).toBe(400);
    expect(mocks.fetchFeed).toHaveBeenCalledTimes(1);
    expect(prepare).not.toHaveBeenCalled();
  });

  it('only resolves and saves automatic Instagram in the opted-in guild', async () => {
    const bindings = {
      CREATOR_INSTAGRAM_GUILD_ID: guildId, CREATOR_INSTAGRAM_USERNAME: 'example',
      CREATOR_INSTAGRAM_ACCESS_TOKEN: 'synthetic-test-secret', CREATOR_INSTAGRAM_GRAPH_VERSION: 'v27.0',
    };
    const source = { action: 'resolve', url: 'https://instagram.com/example/' };
    const link = await call(otherGuild, 'POST', source, bindings);
    expect(await link.json()).toMatchObject({ section: { mode: 'links', platform: 'Instagram', cards: [] } });
    expect(mocks.fetchFeed).not.toHaveBeenCalled();
    mocks.fetchFeed.mockResolvedValueOnce({ status: 'unavailable', platform: 'Instagram' });
    const expired = await call(guildId, 'POST', source, bindings);
    expect(await expired.json()).toMatchObject({ section: { platform: 'Instagram', mode: 'links', cards: [] } });
    mocks.fetchFeed.mockResolvedValueOnce({ status: 'ok', profile: { label: 'Example' }, posts: [
      { title: 'Photo', url: 'https://www.instagram.com/p/photo/' },
    ] });
    const response = await call(guildId, 'POST', source, bindings);
    expect(response.status).toBe(200);
    const { section } = await response.json() as { section: CreatorHub['sections'][number] };
    expect(section).toMatchObject({ platform: 'Instagram', mode: 'automatic', cards: [{ buttonLabel: 'Open post' }] });
    const hub = { title: 'Social profiles', sections: [section] };
    expect((await call(otherGuild, 'PUT', { hub, version: 0 }, bindings)).status).toBe(400);
    expect((await call(otherGuild, 'PUT', { hub: { ...hub, sections: [{ ...section, platform: 'Other' }] }, version: 0 }, bindings)).status).toBe(400);
    expect((await call(guildId, 'PUT', { hub, version: 0 }, bindings)).status).toBe(200);
  });

  it('saves a hidden title with a fifth profile and emits all five native Discord link buttons after reload', async () => {
    mocks.fetchFeed.mockResolvedValue({ status: 'ok', profile: { label: 'Example creator' }, posts: [] });
    const sections = await Promise.all([
      'https://www.youtube.com/@example', 'https://twitch.tv/example', 'https://kick.com/example',
      'https://instagram.com/example/', 'tiktok.com/@example?lang=en',
    ].map(async url => {
      const response = await call(guildId, 'POST', { action: 'resolve', url });
      expect(response.status).toBe(200);
      return (await response.json() as { section: CreatorHub['sections'][number] }).section;
    }));
    const saved = await call(guildId, 'PUT', { hub: { title: 'Creator links', hideTitle: true, sections }, version: 0 });
    expect(saved.status).toBe(200);
    const reloaded = await (await call(guildId)).json() as { hub: CreatorHub };
    expect(reloaded.hub).toMatchObject({ title: 'Creator links', hideTitle: true });
    expect(reloaded.hub.sections[4]).toMatchObject({
      platform: 'TikTok', handle: '@example', mode: 'links', profileUrl: 'https://www.tiktok.com/@example', cards: [],
    });
    const rendered = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: createCreatorHubDraft(reloaded.hub) });
    expect(rendered.valid).toBe(true);
    const payload = JSON.stringify(rendered.discordPayload);
    expect(payload).not.toContain('Creator links');
    expect(payload.match(/"style":5/g)).toHaveLength(5);
    expect(payload).toContain('"label":"@example on TikTok"');
    expect(mocks.fetchFeed).toHaveBeenCalledTimes(1);
  });

  it('enables the daily refresh when a new automatic feed is saved', async () => {
    const first = { enabled: true, status: 'pending' };
    mocks.refreshSet.mockResolvedValue(first);
    const hub = { title: 'Creator links', sections: [{ mode: 'automatic', platform: 'YouTube', handle: '@creator',
      profileUrl: 'https://www.youtube.com/@creator', accent: '#667788', subtitle: '', cards: [] }] };
    const saved = await call(guildId, 'PUT', { hub, version: 0 });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ version: 1, refresh: first });
    expect(mocks.refreshSet).toHaveBeenCalledWith(env.DB, guildId, true);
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

it('repairs the artwork for a specific profile without writing the draft or publishing', async () => {
  const url = 'https://www.youtube.com/watch?v=abcd1234567';
  const section = { profileUrl: 'https://www.youtube.com/@example', cards: [{ url, title: 'Ignore editable fields' }] };
  const imageUrl = 'https://i.ytimg.com/vi/abcd1234567/maxresdefault.jpg';
  mocks.repairMedia.mockResolvedValueOnce({ cards: [{ url, imageUrl }] });
  const response = await call(guildId, 'POST', { action: 'repair-media', section });
  expect(await response.json()).toEqual({ cards: [{ url, imageUrl }] });
  expect(mocks.repairMedia).toHaveBeenCalledWith(section.profileUrl, [{ url }], expect.any(Function), expect.any(Object));
  expect(prepare).not.toHaveBeenCalled();
  expect((await call(guildId, 'POST', { action: 'repair-media', section: { ...section, cards: Array(4).fill({ url }) } })).status).toBe(400);
});
