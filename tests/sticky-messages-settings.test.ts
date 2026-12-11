import { readFile } from 'node:fs/promises';
import { URL as NodeURL } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { sha256Hex } from '../worker/lib/crypto';
import { handleStickyMessages } from '../worker/routes/sticky-messages';
import { authorizeGuildLive } from '../worker/routes/guilds';
import { resolveAuthenticatedSession } from '../worker/routes/auth';
import { fetchDiscordGuildLiveContext } from '../worker/lib/discord-api';
import { buildDestinationChannelsForViewer } from '../worker/lib/publisher';
import type { Env } from '../worker/types';

vi.mock('../worker/routes/auth', async importActual => ({
  ...await importActual<typeof import('../worker/routes/auth')>(), resolveAuthenticatedSession: vi.fn(),
}));
vi.mock('../worker/routes/guilds', async importActual => ({
  ...await importActual<typeof import('../worker/routes/guilds')>(), authorizeGuildLive: vi.fn(),
}));
vi.mock('../worker/lib/discord-api', async importActual => ({
  ...await importActual<typeof import('../worker/lib/discord-api')>(), fetchDiscordGuildLiveContext: vi.fn(),
}));
vi.mock('../worker/lib/publisher', async importActual => ({
  ...await importActual<typeof import('../worker/lib/publisher')>(), buildDestinationChannelsForViewer: vi.fn(),
}));
const guild = { id: '140000000000000000', name: 'Scoped fixture', permissions: '8', icon: null, owner: false };
const channelId = '140000000000000001', actor = '140000000000000002';
const now = 1_780_000_000_000;
const csrf = 'test-csrf-token-123';
const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response(); } }', d1Databases: { DB: 'sticky-settings-fixture' } });
let db: D1Database;
beforeAll(async () => {
  db = await mf.getD1Database('DB') as unknown as D1Database;
  await db.prepare('CREATE TABLE guilds (id TEXT PRIMARY KEY, name TEXT, icon_hash TEXT, created_at TEXT, updated_at TEXT)').run();
  await db.prepare(await readFile(new NodeURL('../migrations/0047_sticky_messages.sql', import.meta.url), 'utf8')).run();
});
afterAll(async () => mf.dispose());
const input = { channelId, content: 'Channel notice', enabled: true, intervalSeconds: 120 };
const call = (body: typeof input, csrfToken: string, flag = 'true') => handleStickyMessages(
  new Request('https://example.test/api/guilds/' + guild.id + '/sticky-messages', {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: 'https://example.test',
      'x-csrf-token': csrfToken },
  }), { DB: db, COMMUNITY_STICKY_MESSAGES_ENABLED: flag } as Env, guild.id, vi.fn(), now,
);

it('requires CSRF, current Administrator authority and a same-server writable destination; saving does not post', async () => {
  vi.mocked(resolveAuthenticatedSession).mockResolvedValue({ session: { user_id: actor, csrf_token_hash: await sha256Hex(csrf) } } as NonNullable<Awaited<ReturnType<typeof resolveAuthenticatedSession>>>);
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, guild, reason: 'manage_guild' });
  expect((await call(input, 'bad-token')).status).toBe(403);
  expect((await call(input, csrf)).status).toBe(403);
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, guild, reason: 'administrator' });
  expect(await (await call(input, csrf, 'false')).json()).toEqual({ available: false, settings: [] });
  expect(vi.mocked(fetchDiscordGuildLiveContext)).not.toHaveBeenCalled();
  vi.mocked(fetchDiscordGuildLiveContext).mockResolvedValue({
    status: 'ok', guild: { id: guild.id, owner_id: actor, roles: [] }, botMember: null, viewerMember: null, channels: [], statusMessage: 'Verified fixture',
  } as Awaited<ReturnType<typeof fetchDiscordGuildLiveContext>>);
  vi.mocked(buildDestinationChannelsForViewer).mockReturnValue([]);
  expect((await call(input, csrf)).status).toBe(403);
  vi.mocked(buildDestinationChannelsForViewer).mockReturnValue([{ id: channelId, botCanSend: true }] as ReturnType<typeof buildDestinationChannelsForViewer>);
  const saved = await call(input, csrf);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual({ available: true, settings: [ {
    channelId, content: input.content, intervalSeconds: 120, enabled: true, state: 'idle', lastMessageId: null, previousMessageId: null,
  } ] });
  const paused = await call({ ...input, enabled: false }, csrf);
  expect(await paused.json()).toMatchObject({ settings: [{ enabled: false }] });
});
