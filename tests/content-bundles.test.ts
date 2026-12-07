import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildContentBundleDraft, parseContentBundleDraft } from '../shared/content-bundles';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';
import { handleContentBundleCollection, handleDeleteContentBundle } from '../worker/routes/content-bundles';
import { sha256Hex } from '../worker/lib/crypto';
import type { Env } from '../worker/types';

const aliceGuild = '450000000000000001';
const bobGuild = '450000000000000002';
const auth = vi.hoisted(() => ({ hash: '' }));

vi.mock('../worker/routes/auth', () => ({
  resolveAuthenticatedSession: async (request: Request) => {
    const user = request.headers.get('authorization');
    return user ? { session: { user_id: user, csrf_token_hash: auth.hash } } : null;
  },
}));
vi.mock('../worker/routes/guilds', () => ({
  authorizeGuildLive: async (actor: { session: { user_id: string } }, _env: unknown, guild: string) => {
    const allowed = actor.session.user_id === (guild.endsWith('1') ? 'alice' : 'bob');
    return allowed ? { ok: true, guild: { name: 'Fixture server' } } : { ok: false, response: new Response('', { status: 403 }) };
  },
}));

const draft = {
  title: 'Episode 12',
  description: 'Full video and the short edit.',
  primaryId: 'video',
  links: [
    { id: 'short', platform: 'tiktok', label: 'The short', url: 'https://www.tiktok.com/@channel/video/12' },
    { id: 'video', platform: 'youtube', label: 'Full video', url: 'https://www.youtube.com/watch?v=episode12' },
  ],
};

describe('Content Bundles assembly', () => {
  it('keeps authored primary and alternates in one Discord message', () => {
    const reviewed = parseContentBundleDraft(draft)!;
    const wire = validateAndRenderEmbedDraft({ ...buildContentBundleDraft(reviewed), senderMode: 'bot' });
    expect(wire.errors).toEqual([]);
    expect(wire.discordPayload).toMatchObject({
      flags: 32768,
      components: [{ type: 17, components: [
        { type: 10, content: expect.stringContaining('Episode 12') },
        { type: 9, accessory: { type: 2, style: 5, label: 'Open primary', url: draft.links[1].url } },
        { type: 9, accessory: { type: 2, style: 5, label: 'Open link', url: draft.links[0].url } },
      ] }],
    });
  });

  it('rejects implicit primary, duplicate links, credentials and lookalike platform URLs', () => {
    expect(parseContentBundleDraft({ ...draft, primaryId: 'missing' })).toBeNull();
    expect(parseContentBundleDraft({ ...draft, links: [draft.links[0], { ...draft.links[0], id: 'video' }] })).toBeNull();
    for (const url of ['javascript:alert(1)', 'https://www.youtube.com.evil.example/watch?v=12', 'https://user@youtube.com/watch?v=12']) {
      expect(parseContentBundleDraft({ ...draft, links: [draft.links[0], { ...draft.links[1], url }] })).toBeNull();
    }
    expect(parseContentBundleDraft({ ...draft, links: [draft.links[0], {
      ...draft.links[1], platform: 'other', url: 'https://discord.com/api/v10/webhooks/123/private',
    }] })).toBeNull();
  });
});

describe('Content Bundles D1 routes', () => {
  let mf: Miniflare;
  let env: Env;
  const token = 'fixture-csrf-token-bundle';
  const endpoint = (guild: string) => 'https://intendant.test/api/guilds/' + guild + '/content-bundles';
  const query = (user: string, guild: string, method: string, body?: unknown, csrf = token) =>
    new Request(endpoint(guild), {
      method, headers: { Origin: 'https://intendant.test', Authorization: user, 'X-CSRF-Token': csrf },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  beforeAll(async () => {
    auth.hash = await sha256Hex(token);
    mf = new Miniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'test-content-bundles' },
    });
    const db = await mf.getD1Database('DB') as unknown as D1Database;
    for (const name of ['0001_initial.sql', '0027_content_bundles.sql']) {
      const sql = readFileSync(resolve(import.meta.dirname, '../migrations', name), 'utf8');
      for (const statement of sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim()).filter(Boolean)) {
        await db.prepare(statement).run();
      }
    }
    env = { DB: db } as Env;
  });
  afterAll(async () => { await mf?.dispose(); });

  it('isolates guild data, never merges matching titles, and rejects stale changes', async () => {
    expect((await handleContentBundleCollection(query('', aliceGuild, 'GET'), env, aliceGuild)).status).toBe(401);
    expect((await handleContentBundleCollection(query('alice', aliceGuild, 'POST', draft, 'wrong'), env, aliceGuild)).status).toBe(403);
    const save = (user: string, guild: string, body: unknown) =>
      handleContentBundleCollection(query(user, guild, 'POST', body), env, guild);
    const response = await save('alice', aliceGuild, draft);
    expect(response.status).toBe(201);
    const { bundle } = await response.json() as { bundle: { id: string; version: number } };
    const duplicateTitle = await save('alice', aliceGuild, { ...draft, description: 'Separate review.' });
    expect(duplicateTitle.status).toBe(201);
    expect(await duplicateTitle.json()).not.toMatchObject({ bundle: { id: bundle.id } });
    expect((await save('bob', aliceGuild, draft)).status).toBe(403);

    const list = await handleContentBundleCollection(query('bob', bobGuild, 'GET'), env, bobGuild);
    expect(await list.json()).toEqual({ bundles: [] });
    const change = { ...draft, ...bundle, title: 'Updated title' };
    expect((await save('bob', bobGuild, change)).status).toBe(409);
    const updated = await save('alice', aliceGuild, change);
    expect(await updated.json()).toMatchObject({ bundle: { version: 2, title: 'Updated title' } });
    expect((await save('alice', aliceGuild, change)).status).toBe(409);
    const remove = (version: number) => handleDeleteContentBundle(new Request(
      endpoint(aliceGuild) + '/' + bundle.id + '?version=' + version,
      { method: 'DELETE', headers: { Origin: 'https://intendant.test', Authorization: 'alice', 'X-CSRF-Token': token } },
    ), env, aliceGuild, bundle.id);
    expect((await remove(1)).status).toBe(409);
    expect((await remove(2)).status).toBe(200);
    const remaining = await handleContentBundleCollection(query('alice', aliceGuild, 'GET'), env, aliceGuild);
    expect(await remaining.json()).toMatchObject({ bundles: [{ title: draft.title }] });
  });
});