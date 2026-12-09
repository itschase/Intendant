import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createCreatorHubDraft, validateCreatorHub, visibleCreatorCards, type CreatorHub } from '../shared/creator-hub';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';
import type { FetchLike } from '../worker/lib/discord-api';
import { bindCreatorHubPublication, readCreatorHubRefresh, runCreatorHubRefresh, setCreatorHubRefresh, updateBoundCreatorHub } from '../worker/lib/creator-hub-refresh';

const provider = vi.hoisted(() => vi.fn());
vi.mock('../worker/lib/creator-feed-provider', async (original) => ({ ...await original<typeof import('../worker/lib/creator-feed-provider')>(), refreshCreatorFeed: provider }));
const day = 24 * 60 * 60 * 1000;
const scheduled = Date.UTC(2026, 11, 8, 6, 25);
const guild = '110000000000000001', separate = '110000000000000002', paused = '110000000000000003';
const actor = '130000000000000001', channel = '140000000000000001', message = '150000000000000001';
const profile = 'https://www.youtube.com/@example';
const post = { title: 'Old card', description: '', url: 'https://www.youtube.com/watch?v=abcd1234567', buttonLabel: 'Open post' };
const manual = { platform: 'Instagram', handle: '@manual', profileUrl: 'https://www.instagram.com/manual/', accent: '#445566', subtitle: '', cards: [] };
const draft = validateCreatorHub({ title: 'Original', sections: [
  { platform: 'YouTube', handle: '@example', profileUrl: profile, mode: 'automatic', accent: '#445566', subtitle: '', cards: [post] },
  manual,
] });

let runtime: Miniflare;
let db: D1Database;
beforeAll(async () => {
  runtime = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'creator-hub-refresh' } });
  db = await runtime.getD1Database('DB') as unknown as D1Database;
  await db.prepare('CREATE TABLE guilds (id TEXT PRIMARY KEY)').run();
  for (const file of ['0023_creator_hubs.sql', '0004_embed_studio_social_alerts.sql', '0031_creator_hub_refresh.sql', '0033_creator_hub_cadence.sql', '0035_creator_hub_replacement.sql', '0036_creator_hub_companion.sql']) {
    const text = await readFile(resolve(dirname(fileURLToPath(import.meta.url)), '../migrations', file), 'utf8');
    for (const stmt of text.replace(/^--.*$/gm, '').split(';').filter(s => s.trim())) {
      if (file.startsWith('0004') && !stmt.includes('CREATE TABLE IF NOT EXISTS embed_publications')) continue;
      await db.prepare(stmt).run();
    }
  }
  for (const id of [guild, separate, paused]) {
    await db.prepare('INSERT INTO guilds VALUES (?)').bind(id).run();
    await db.prepare('INSERT INTO creator_hubs VALUES (?, 1, ?, ?, ?)').bind(id, JSON.stringify(draft), actor, '2026-12-07').run();
  }
});
afterAll(async () => { await runtime?.dispose(); });

async function makeReceipt(id: string, guildId: string, hub: CreatorHub, receiptActor = actor) {
  const rendered = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: createCreatorHubDraft(hub), variables: {}, senderMode: 'bot' });
  if (!rendered.valid) throw Error('Invalid test fixture');
  await db.prepare(
    "INSERT INTO embed_publications (id,guild_id,template_id,revision_id,revision_version,message_mode,channel_id,channel_name,sender_mode,sender_name_snapshot,status,discord_message_id,rendered_summary,payload_snapshot_json,actor_user_id,actor_label,created_at,updated_at) " +
    "VALUES (?,?,'t','r',1,'components_v2',?,'updates','bot','Test','sent',?,'Creator Hub',?,?,'Test','2026-12-07','2026-12-07')",
  ).bind(id, guildId, channel, message, JSON.stringify({ discordPayload: rendered.discordPayload, senderMode: 'bot', messageMode: 'components_v2' }), receiptActor).run();
}

function source(title: string) {
  provider.mockResolvedValue({ status: 'ok', profile: { platform: 'YouTube', label: 'Example Creator', url: 'https://www.youtube.com/channel/UCx123456789012345678901', handle: '@example', avatarUrl: 'https://yt3.googleusercontent.com/fixture' }, posts: [{ title, url: 'https://www.youtube.com/watch?v=abcd1234567' }] });
}

it('refreshes only opted-in sources, claims once, and edits the exact prior bot message without a new send', async () => {
  await makeReceipt('foreign', separate, draft);
  await makeReceipt('different-payload', guild, { ...draft, title: 'Not the Hub' });
  await makeReceipt('hub', guild, draft);
  expect(await bindCreatorHubPublication(db, guild, 'foreign', actor, scheduled - 1)).toBe(false);
  expect(await bindCreatorHubPublication(db, guild, 'different-payload', actor, scheduled - 1)).toBe(false);
  expect(await bindCreatorHubPublication(db, guild, 'hub', '130000000000000002', scheduled - 1)).toBe(false);
  expect(await bindCreatorHubPublication(db, guild, 'hub', actor, scheduled - 1)).toBe(true);
  expect(await readCreatorHubRefresh(db, separate)).toBeNull();
  await setCreatorHubRefresh(db, paused, false, scheduled - 1);
  await setCreatorHubRefresh(db, guild, true, scheduled - 1);
  source('Latest card');
  const fetcher = vi.fn<FetchLike>(async (url, options) => {
    expect(options?.method).toBe('PATCH');
    expect(String(url)).toMatch(new RegExp('/channels/' + channel + '/messages/' + message + '$'));
    expect(JSON.stringify(options?.body)).toContain('Latest card');
    return Response.json({ id: message, channel_id: channel });
  });
  const env = { DB: db, DISCORD_BOT_TOKEN: 'fixture-discord' };
  const concurrent = await Promise.all([runCreatorHubRefresh(env, fetcher, scheduled, scheduled), runCreatorHubRefresh(env, fetcher, scheduled, scheduled)]);
  expect(concurrent.reduce((n, result) => n + result.edited, 0)).toBe(1);
  expect(provider).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await readCreatorHubRefresh(db, guild)).toMatchObject({ status: 'updated', publicationId: 'hub', nextCheckAt: new Date(scheduled + day).toISOString() });
  expect(await readCreatorHubRefresh(db, paused)).toMatchObject({ enabled: false, lastCheckedAt: null });
  const current = await db.prepare('SELECT hub_json FROM creator_hubs WHERE guild_id = ?').bind(guild).first<string>('hub_json');
  expect(JSON.parse(current!).sections[1]).toEqual(validateCreatorHub(draft).sections[1]);
  await runCreatorHubRefresh(env, fetcher, scheduled + day, scheduled + day);
  expect(fetcher).toHaveBeenCalledTimes(1);

  provider.mockResolvedValue({ status: 'unavailable' });
  await runCreatorHubRefresh(env, fetcher, scheduled + 2 * day, scheduled + 2 * day);
  expect(await readCreatorHubRefresh(db, guild)).toMatchObject({ status: 'source_unavailable', lastSuccessAt: new Date(scheduled + day).toISOString() });
  const retained = await db.prepare('SELECT hub_json FROM creator_hubs WHERE guild_id = ?').bind(guild).first<string>('hub_json');
  expect(JSON.parse(retained!).sections[0].cards[0].title).toBe('Latest card');

  // User edited their working draft since the last publish. A newer feed updates
  // that draft, but must not silently publish the operator's new title.
  source('Newest card');
  await db.prepare("UPDATE creator_hubs SET version = version + 1, hub_json = json_set(hub_json, '$.title', 'Unpublished title') WHERE guild_id = ?").bind(guild).run();
  await runCreatorHubRefresh(env, fetcher, scheduled + 3 * day, scheduled + 3 * day);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await readCreatorHubRefresh(db, guild)).toMatchObject({ status: 'republish_required' });

  const newVersion = await db.prepare('SELECT version FROM creator_hubs WHERE guild_id = ?').bind(guild).first<number>('version');
  const manualPatch = vi.fn<FetchLike>(async (url, options) => {
    expect(options?.method).toBe('PATCH');
    expect(String(url)).toContain('/messages/' + message);
    expect(String(options?.body)).toContain('Unpublished title');
    return Response.json({ id: message, channel_id: channel });
  });
  expect(await updateBoundCreatorHub(env, guild, newVersion! - 1, manualPatch)).toBe('conflict');
  expect(manualPatch).not.toHaveBeenCalled();
  expect(await updateBoundCreatorHub(env, guild, newVersion!, manualPatch)).toBe('updated');
  expect(await updateBoundCreatorHub(env, guild, newVersion!, manualPatch)).toBe('updated');
  expect(manualPatch).toHaveBeenCalledTimes(1);

  await db.prepare('UPDATE creator_hubs SET version = version + 1, hub_json = ? WHERE guild_id = ?')
    .bind(JSON.stringify({ ...draft, sections: [manual] }), guild).run();
  const noSources = provider.mock.calls.length;
  await runCreatorHubRefresh(env, fetcher, scheduled + 4 * day, scheduled + 4 * day);
  expect(await readCreatorHubRefresh(db, guild)).toMatchObject({ enabled: false, status: 'no_sources', nextCheckAt: null });
  await runCreatorHubRefresh(env, fetcher, scheduled + 5 * day, scheduled + 5 * day);
  expect(provider).toHaveBeenCalledTimes(noSources);
  await db.prepare('UPDATE creator_hubs SET version = version + 1, hub_json = ? WHERE guild_id = ?').bind(JSON.stringify(draft), guild).run();
  expect(await setCreatorHubRefresh(db, guild, true, scheduled + 5 * day)).toMatchObject({ enabled: true });
});


it('uses the saved cadence and rate-limits one-server manual checks without rescheduling it', async () => {
  source('Manual check result');
  const now = scheduled + 10 * day;
  const env = { DB: db };
  const fetcher = vi.fn<FetchLike>();
  const state = await setCreatorHubRefresh(db, separate, true, now - 1, 3);
  expect(state).toMatchObject({ cadenceDays: 3, nextCheckAt: new Date(now).toISOString() });
  expect(await runCreatorHubRefresh(env, fetcher, now, now, separate)).toMatchObject({ checked: 1 });
  expect(await runCreatorHubRefresh(env, fetcher, now + 1, now + 1, separate)).toMatchObject({ checked: 0 });
  expect(await readCreatorHubRefresh(db, separate)).toMatchObject({ nextCheckAt: new Date(now).toISOString() });
  await setCreatorHubRefresh(db, guild, false, now);
  const checksBeforeDaily = provider.mock.calls.length;
  await runCreatorHubRefresh(env, fetcher, now, now);
  expect(provider).toHaveBeenCalledTimes(checksBeforeDaily);
  expect(await readCreatorHubRefresh(db, separate)).toMatchObject({ cadenceDays: 3, nextCheckAt: new Date(now + 3 * day).toISOString() });
  const fresh = 'Refresh even while paused';
  source(fresh);
  const pausedFetch = vi.fn<FetchLike>();
  expect(await runCreatorHubRefresh(env, pausedFetch, now, now, paused)).toMatchObject({ checked: 1, failed: 0 });
  expect(await readCreatorHubRefresh(db, paused)).toMatchObject({ enabled: false, nextCheckAt: null, lastCheckedAt: new Date(now).toISOString() });
  const stored = await db.prepare('SELECT hub_json FROM creator_hubs WHERE guild_id = ?').bind(paused).first<string>('hub_json');
  expect(JSON.parse(stored!).sections[0].cards[0].title).toBe(fresh);
  expect(await runCreatorHubRefresh(env, pausedFetch, now + 1, now + 1, paused)).toMatchObject({ checked: 0 });
  expect(pausedFetch).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

it('refreshes the automatic cards beneath a saved pin and edits only the bound publication', async () => {
  const now = scheduled + 14 * day;
  const current = validateCreatorHub({ ...draft, sections: [{
    ...draft.sections[0], pinnedCards: [post],
    cardOverrides: [{ url: post.url, title: 'Featured archive', description: 'Saved caption' }],
  }] });
  await db.prepare('UPDATE creator_hubs SET hub_json = ?, version = version + 1 WHERE guild_id = ?').bind(JSON.stringify(current), paused).run();
  await makeReceipt('editorial-hub', paused, current);
  expect(await bindCreatorHubPublication(db, paused, 'editorial-hub', actor, now - 1)).toBe(true);
  await setCreatorHubRefresh(db, paused, true, now - 1);
  const fresh = { title: 'Newest upload', url: 'https://www.youtube.com/watch?v=abcd7654321' };
  provider.mockResolvedValueOnce({ status: 'ok', profile: { platform: 'YouTube', label: 'Example Creator' }, posts: [fresh] });
  const patcher = vi.fn<FetchLike>(async (_url, options) => {
    expect(options?.method).toBe('PATCH');
    const payload = String(options?.body);
    expect(payload).toContain('Featured archive');
    expect(payload).toContain('Saved caption');
    expect(payload.indexOf(post.url)).toBeLessThan(payload.indexOf(fresh.url));
    return Response.json({ id: message, channel_id: channel });
  });
  expect(await runCreatorHubRefresh({ DB: db, DISCORD_BOT_TOKEN: 'fixture-discord' }, patcher, now, now, paused))
    .toMatchObject({ edited: 1, failed: 0 });
  const stored = await db.prepare('SELECT hub_json FROM creator_hubs WHERE guild_id = ?').bind(paused).first<string>('hub_json');
  const section = validateCreatorHub(JSON.parse(stored!)).sections[0];
  expect(section.cards.map(card => card.url)).toEqual([fresh.url]);
  expect(visibleCreatorCards(section).map(card => card.title)).toEqual(['Featured archive', 'Newest upload']);
  expect(patcher).toHaveBeenCalledTimes(1);
});

it('records health independently for mixed feeds and does not treat legacy identity cache as a successful check', async () => {
  const now = scheduled + 16 * day;
  const secondUrl = 'https://www.youtube.com/@second';
  const twitchUrl = 'https://www.twitch.tv/archives';
  const broken = { ...draft.sections[0] };
  const mixed = validateCreatorHub({ title: 'Mixed', sections: [
    broken,
    { ...broken, cards: [], profileUrl: secondUrl, handle: '@second' },
    { ...broken, cards: [], platform: 'Twitch', profileUrl: twitchUrl, handle: '@archives' },
  ] });
  const originalProfile = { platform: 'YouTube', label: 'Example', handle: '@example', url: 'https://www.youtube.com/channel/UCx123456789012345678901' };
  await db.prepare('UPDATE creator_hubs SET hub_json = ?, version = version + 1 WHERE guild_id = ?').bind(JSON.stringify(mixed), paused).run();
  await setCreatorHubRefresh(db, paused, true, now - 1);
  await db.prepare('UPDATE creator_hub_refresh SET cache_json = ? WHERE guild_id = ?')
    .bind(JSON.stringify([{ sourceUrl: profile, profile: originalProfile, resolvedAt: now - day }]), paused).run();
  expect((await readCreatorHubRefresh(db, paused))?.sources).toEqual([]);
  provider.mockReset();
  provider.mockResolvedValueOnce({ status: 'unavailable' })
    .mockResolvedValueOnce({ status: 'ok', profile: { ...originalProfile, handle: '@second' }, posts: [] })
    .mockResolvedValueOnce({ status: 'unsupported' });
  const fetcher = vi.fn<FetchLike>();
  expect(await runCreatorHubRefresh({ DB: db }, fetcher, now, now, paused)).toMatchObject({ checked: 1, failed: 0 });
  expect(provider.mock.calls[0][2]).toMatchObject({ sourceUrl: profile, profile: originalProfile });
  expect((await readCreatorHubRefresh(db, paused))?.sources).toEqual([
    { sourceUrl: profile, status: 'unavailable', lastCheckedAt: new Date(now).toISOString(), lastSuccessAt: null },
    { sourceUrl: secondUrl, status: 'current', lastCheckedAt: new Date(now).toISOString(), lastSuccessAt: new Date(now).toISOString() },
    { sourceUrl: twitchUrl, status: 'not_connected', lastCheckedAt: new Date(now).toISOString(), lastSuccessAt: null },
  ]);
  const stored = await db.prepare('SELECT hub_json FROM creator_hubs WHERE guild_id = ?').bind(paused).first<string>('hub_json');
  expect(validateCreatorHub(JSON.parse(stored!)).sections[0].cards).toEqual(broken.cards);
  expect(fetcher).not.toHaveBeenCalled();

  const later = now + day;
  provider.mockResolvedValue({ status: 'unavailable' });
  await runCreatorHubRefresh({ DB: db }, fetcher, later, later, paused);
  expect((await readCreatorHubRefresh(db, paused))?.sources?.[1]).toEqual({
    sourceUrl: secondUrl, status: 'unavailable', lastCheckedAt: new Date(later).toISOString(), lastSuccessAt: new Date(now).toISOString(),
  });
});

it('distinguishes capped checks from provider failures without exceeding the outbound cap', async () => {
  const now = scheduled + 18 * day;
  const second = 'https://www.youtube.com/@second';
  await db.prepare('UPDATE creator_hubs SET hub_json = ?, version = version + 1 WHERE guild_id = ?')
    .bind(JSON.stringify({ ...draft, sections: [draft.sections[0], { ...draft.sections[0], handle: '@second', profileUrl: second }] }), paused).run();
  await setCreatorHubRefresh(db, paused, true, now - 1);
  provider.mockReset();
  provider.mockImplementationOnce(async (_profile, fetcher: FetchLike) => {
    for (let i = 0; i < 25; i++) {
      await fetcher('https://www.youtube.com/fixture');
    }
    return { status: 'unavailable' };
  });
  const fetcher = vi.fn<FetchLike>().mockResolvedValue(Response.json({}));
  await runCreatorHubRefresh({ DB: db }, fetcher, now, now, paused);
  expect(fetcher).toHaveBeenCalledTimes(24);
  expect(provider).toHaveBeenCalledTimes(1);
  expect((await readCreatorHubRefresh(db, paused))?.sources).toMatchObject([
    { sourceUrl: profile, status: 'deferred', lastCheckedAt: new Date(now).toISOString() },
    { sourceUrl: second, status: 'deferred', lastCheckedAt: new Date(now - day).toISOString() },
  ]);
});


it('refreshes the thumbnail strip in place while preserving the cover, creator text, and extra socials', async () => {
  const frontGuild = '110000000000000077';
  const hero = 'https://images.example.com/creator-cover.webp';
  const oldImage = 'https://images.example.com/old.webp';
  const newImage = 'https://images.example.com/new.webp';
  const hub = validateCreatorHub({ ...draft, creatorName: 'Front Page', introduction: 'Welcome here', coverUrl: hero,
    profileLinks: [{ label: 'Bluesky', url: 'https://bsky.app/profile/creator.example' }],
    sections: [{ ...draft.sections[0], layout: 'compact', cards: [{ ...post, imageUrl: oldImage }] }],
  });
  await db.prepare('INSERT INTO guilds VALUES (?)').bind(frontGuild).run();
  await db.prepare('INSERT INTO creator_hubs VALUES (?, 1, ?, ?, ?)').bind(frontGuild, JSON.stringify(hub), actor, '2026-12-07').run();
  await makeReceipt('front-page', frontGuild, hub);
  expect(await bindCreatorHubPublication(db, frontGuild, 'front-page', actor, scheduled - 1)).toBe(true);
  await setCreatorHubRefresh(db, frontGuild, true, scheduled - 1);
  provider.mockResolvedValue({ status: 'ok', profile: {
    platform: 'YouTube', label: 'Example Creator', url: profile, handle: '@example',
  }, posts: [{ title: 'New upload', url: 'https://www.youtube.com/watch?v=abcd1234567', imageUrl: newImage }] });
  const fetcher = vi.fn<FetchLike>(async (url, options) => {
    expect(options?.method).toBe('PATCH');
    expect(String(url)).toContain('/messages/' + message);
    const body = String(options?.body);
    for (const value of [hero, newImage, 'Front Page', 'Bluesky', 'New upload']) expect(body).toContain(value);
    expect(body).not.toContain(oldImage);
    return Response.json({ id: message, channel_id: channel });
  });
  const env = { DB: db, DISCORD_BOT_TOKEN: 'fixture-discord' };
  const refresh = await runCreatorHubRefresh(env, fetcher, scheduled, scheduled, frontGuild);
  expect(refresh.edited).toBe(1);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await readCreatorHubRefresh(db, frontGuild)).toMatchObject({
    lastSuccessAt: new Date(scheduled).toISOString(),
    nextCheckAt: new Date(scheduled).toISOString() // Targeted checks leave the daily slot unchanged.,
  });
  provider.mockResolvedValue({ status: 'unavailable' });
  await runCreatorHubRefresh(env, fetcher, scheduled + day, scheduled + day, frontGuild);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const stored = await db.prepare('SELECT hub_json FROM creator_hubs WHERE guild_id = ?').bind(frontGuild).first<string>('hub_json');
  expect(JSON.parse(stored!).sections[0].cards[0].imageUrl).toBe(newImage);
  await setCreatorHubRefresh(db, frontGuild, false, scheduled + day);
});
