import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createCreatorHubDraft, validateCreatorHub } from '../shared/creator-hub';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';
import { publishCreatorHubCompanion, publishCreatorHubMessage, retryCreatorHubRetirement } from '../worker/lib/creator-hub-publication';
import { bindCreatorHubPublication, readCreatorHubRefresh, updateBoundCreatorHub } from '../worker/lib/creator-hub-refresh';
import type { FetchLike } from '../worker/lib/discord-api';
import type { PublishRevisionParams } from '../worker/lib/publisher';
import type { Env } from '../worker/types';

const publish = vi.hoisted(() => vi.fn());
vi.mock('../worker/lib/publisher', async original => ({
  ...await original<typeof import('../worker/lib/publisher')>(), publishTemplateRevisionToDiscord: publish,
}));
vi.mock('../worker/lib/discord-api', async original => ({
  ...await original<typeof import('../worker/lib/discord-api')>(),
  inspectBotInstallation: vi.fn().mockResolvedValue({ installationStatus: 'installed', hasAdministratorGrant: true }),
}));

const guildId = '110000000000000001', otherGuild = '110000000000000002', bot = '120000000000000001';
const user = '130000000000000001', oldChannel = '140000000000000001', channel = '140000000000000002';
const oldMessage = '150000000000000001', newMessage = '150000000000000002';
const actor = { actorLabel: 'Operator', actorUserId: user, viewerGuild: { id: guildId, name: 'Example', icon: null, owner: true, permissions: '8' } };
const hub = validateCreatorHub({ title: 'Creator Hub', sections: [{ platform: 'YouTube',
  profileUrl: 'https://www.youtube.com/@creator', handle: '@creator', accent: '#000000', subtitle: '', cards: [] }] });
const snapshot = JSON.stringify({
  discordPayload: validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: createCreatorHubDraft(hub), variables: {}, senderMode: 'bot' }).discordPayload,
  senderMode: 'bot', messageMode: 'components_v2',
});
let runtime: Miniflare;
let env: Env;
const now = '2026-12-08';
beforeAll(async () => {
  runtime = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'creator-hub-publication' } });
  env = { DB: await runtime.getD1Database('DB') as unknown as D1Database, DISCORD_BOT_TOKEN: 'fixture-bot-token', DISCORD_CLIENT_ID: bot };
  for (const file of ['0001_initial.sql', '0004_embed_studio_social_alerts.sql', '0023_creator_hubs.sql', '0031_creator_hub_refresh.sql', '0033_creator_hub_cadence.sql', '0035_creator_hub_replacement.sql', '0036_creator_hub_companion.sql']) {
    const fileContents = await readFile(resolve(dirname(fileURLToPath(import.meta.url)), '../migrations', file), 'utf8');
    for (const sql of fileContents.replace(/^--.*$/gm, '').split(';').filter(stmt => stmt.trim())) await env.DB.prepare(sql).run();
  }
  for (const id of [guildId, otherGuild]) {
    await env.DB.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(id, 'Server', now, now).run();
    await env.DB.prepare('INSERT INTO creator_hubs VALUES (?, 1, ?, ?, ?)').bind(id, JSON.stringify(hub), user, now).run();
  }
});
afterAll(async () => { await runtime?.dispose(); });

async function receipt(id: string, guild: string, channelId: string, msg: string, payload = snapshot) {
  await env.DB.prepare(
    "INSERT INTO embed_publications (id,guild_id,template_id,revision_id,revision_version,message_mode,channel_id,channel_name,sender_mode,sender_name_snapshot,status,discord_message_id,rendered_summary,payload_snapshot_json,actor_user_id,actor_label,created_at,updated_at) " +
    "VALUES (?,?,'t','r',1,'components_v2',?,'updates','bot','Test','sent',?,'Creator Hub',?,?,'Test',?,?)",
  ).bind(id, guild, channelId, msg, payload, user, now, now).run();
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM creator_hub_refresh').run();
  await env.DB.prepare('UPDATE creator_hubs SET hub_json = ? WHERE guild_id = ?').bind(JSON.stringify(hub), guildId).run();
  await env.DB.prepare('DELETE FROM embed_publications').run();
  await receipt('old-post', guildId, oldChannel, oldMessage);
  await receipt('other-post', otherGuild, channel, '150000000000000003');
  expect(await bindCreatorHubPublication(env.DB, guildId, 'old-post', user)).toBe(true);
  publish.mockReset().mockImplementation(async (params: PublishRevisionParams) => {
    await receipt('new-post', params.guildId, params.channelId, newMessage);
    return { ok: true, publication: { id: 'new-post', discordMessageId: newMessage, channelId: params.channelId } };
  });
});
function replace(fetcher: FetchLike, expectedPublicationId: string | null = 'old-post', version = 1) {
  return publishCreatorHubMessage(env, { ...actor, guildId, channelId: channel, version, expectedPublicationId,
    appOrigin: 'https://intendant.example', fetcher });
}

function discord(options: { pinned?: boolean; newPinned?: boolean; pinRefusal?: boolean; deleteStatus?: number; newMissing?: boolean; author?: string } = {}) {
  return vi.fn<FetchLike>(async (raw, init) => {
    const url = String(raw);
    const old = url.endsWith('/' + oldMessage), channelId = old ? oldChannel : channel;
    expect(url).toContain('/channels/' + channelId + '/messages');
    if (init?.method === 'GET') {
      if (!old && options.newMissing) return Response.json({ code: 10008 }, { status: 404 });
      return Response.json({ id: old ? oldMessage : newMessage, channel_id: channelId,
        author: { id: old ? options.author ?? bot : bot }, pinned: (old ? options.pinned : options.newPinned) ?? false });
    }
    expect((await readCreatorHubRefresh(env.DB, guildId))?.publicationId).toBe('new-post');
    if (init?.method === 'PUT') {
      expect(url).toContain('/messages/pins/' + newMessage);
      return new Response(null, { status: options.pinRefusal ? 403 : 204 });
    }
    expect(init?.method).toBe('DELETE');
    expect(old).toBe(true);
    return options.deleteStatus === 404 ? Response.json({ code: 10008 }, { status: 404 })
      : new Response(null, { status: options.deleteStatus ?? 204 });
  });
}
async function oldStatus() {
  return env.DB.prepare("SELECT status FROM embed_publications WHERE guild_id = ? AND id = 'old-post'")
    .bind(guildId).first<string>('status');
}
it('links before deleting, preserves a Discord pin, and will not replace from a stale tab', async () => {
  const fetcher = discord({ pinned: true });
  expect(await replace(fetcher)).toEqual({ ok: true, retired: true, cleanupPending: false });
  expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET', 'PUT', 'DELETE']);
  expect(await oldStatus()).toBe('deleted');
  expect(await readCreatorHubRefresh(env.DB, guildId)).toMatchObject({ publicationId: 'new-post' });
  expect(await replace(fetcher)).toMatchObject({ ok: false, status: 409 });
  expect(await bindCreatorHubPublication(env.DB, guildId, 'old-post', user)).toBe(false);
  expect(publish).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(await env.DB.prepare("SELECT status FROM embed_publications WHERE id = 'other-post'").first('status')).toBe('sent');
});
it('keeps the original when the send fails and does not hand a forged ID to Discord', async () => {
  const fetcher = discord();
  publish.mockResolvedValueOnce({ ok: false, status: 502, code: 'SEND', error: 'No confirmation' });
  expect(await replace(fetcher, 'other-post')).toMatchObject({ ok: false, status: 409 });
  expect(await replace(fetcher, 'old-post', 2)).toMatchObject({ ok: false, status: 409 });
  expect(await replace(fetcher)).toMatchObject({ ok: false, status: 502 });
  expect(fetcher).not.toHaveBeenCalled();
  expect(await oldStatus()).toBe('sent');
  expect(await readCreatorHubRefresh(env.DB, guildId)).toMatchObject({ publicationId: 'old-post' });
});
it('retains the old post on pin failure and retries cleanup without another send', async () => {
  const failed = discord({ pinned: true, pinRefusal: true });
  expect(await replace(failed)).toEqual({ ok: true, retired: false, cleanupPending: true });
  expect(failed.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET', 'PUT']);
  expect(await oldStatus()).toBe('sent');
  expect(await readCreatorHubRefresh(env.DB, guildId)).toMatchObject({ publicationId: 'new-post', retirementPending: true });
  expect(await replace(discord(), 'new-post')).toMatchObject({ ok: false, status: 409 });
  const retry = discord({ pinned: true, newPinned: true, deleteStatus: 404 });
  expect(await retryCreatorHubRetirement(env, guildId, actor, retry)).toEqual({ ok: true, retired: true, cleanupPending: false });
  expect(retry.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET', 'DELETE']);
  expect(await oldStatus()).toBe('deleted');
  expect(publish).toHaveBeenCalledTimes(1);
});
it('will not delete if the replacement disappeared or the prior author differs', async () => {
  const missing = discord({ newMissing: true });
  expect(await replace(missing)).toMatchObject({ ok: false, status: 409 });
  expect(missing.mock.calls.map(([, init]) => init?.method)).toEqual(['GET']);
  const otherAuthor = discord({ author: user });
  publish.mockResolvedValueOnce({ ok: true, publication: { id: 'new-post', discordMessageId: newMessage, channelId: channel } });
  expect(await replace(otherAuthor)).toEqual({ ok: true, retired: false, cleanupPending: true });
  expect(otherAuthor.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET']);
  expect(await oldStatus()).toBe('sent');
});
it('rejects a receipt that points to the current Discord message', async () => {
  const fetcher = discord();
  publish.mockImplementationOnce(async () => {
    await receipt('new-post', guildId, oldChannel, oldMessage);
    return { ok: true, publication: { id: 'new-post', discordMessageId: oldMessage, channelId: oldChannel } };
  });
  expect(await publishCreatorHubMessage(env, { ...actor, guildId, channelId: oldChannel, version: 1, expectedPublicationId: 'old-post',
    appOrigin: 'https://intendant.example', fetcher })).toMatchObject({ ok: false, status: 409 });
  expect(fetcher).not.toHaveBeenCalled();
  expect(await oldStatus()).toBe('sent');
});


it('does not send twice when two tabs race to replace the same binding', async () => {
  const fetcher = discord();
  const results = await Promise.all([replace(fetcher), replace(fetcher)]);
  expect(results.filter(row => row.ok)).toHaveLength(1);
  expect(publish).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET', 'DELETE']);
});

it('verifies and links the first post without checking or deleting another server message', async () => {
  await env.DB.prepare('DELETE FROM creator_hub_refresh WHERE guild_id = ?').bind(guildId).run();
  const fetcher = discord();
  expect(await replace(fetcher, null)).toEqual({ ok: true, retired: false, cleanupPending: false });
  expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET']);
  expect(await oldStatus()).toBe('sent');
  expect(await readCreatorHubRefresh(env.DB, guildId)).toMatchObject({ publicationId: 'new-post' });
});

it('relinks a confirmed original if a failed replacement was later removed externally', async () => {
  const refused = discord({ deleteStatus: 403 });
  expect(await replace(refused)).toMatchObject({ cleanupPending: true });
  const missing = discord({ newMissing: true });
  expect(await retryCreatorHubRetirement(env, guildId, actor, missing)).toEqual({ ok: true, retired: false, cleanupPending: false, restored: true });
  expect(missing.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET']);
  expect(await oldStatus()).toBe('sent');
  expect(await readCreatorHubRefresh(env.DB, guildId)).toMatchObject({ publicationId: 'old-post', status: 'republish_required' });
});

const attachedId = '150000000000000004', nextCompanionId = '150000000000000005';
async function addCompanionProfiles() {
  const featured = Array.from({ length: 4 }, (_, i) => ({
    platform: 'YouTube', handle: '@creator' + i, profileUrl: 'https://www.youtube.com/@creator' + i, accent: '#000000', subtitle: '', cards: [],
  }));
  const next = validateCreatorHub({ ...hub, sections: [...hub.sections, ...featured,
    { platform: 'Snapchat', handle: '@creator', profileUrl: 'https://www.snapchat.com/@creator', accent: '#FFFC00', subtitle: '', cards: [] },
    { platform: 'X', handle: '@creator', profileUrl: 'https://x.com/creator', accent: '#101010', subtitle: '', cards: [] }] });
  await env.DB.prepare('UPDATE creator_hubs SET hub_json = ? WHERE guild_id = ?').bind(JSON.stringify(next), guildId).run();
  const grouped = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: createCreatorHubDraft(next), variables: {}, senderMode: 'bot' });
  const serialized = JSON.stringify({ discordPayload: grouped.discordPayload, senderMode: 'bot', messageMode: 'components_v2' });
  await env.DB.prepare("UPDATE embed_publications SET payload_snapshot_json = ? WHERE id = 'old-post'").bind(serialized).run();
  await env.DB.prepare('UPDATE creator_hub_refresh SET publication_snapshot = ? WHERE guild_id = ?').bind(serialized, guildId).run();
}
async function storePairSend(params: PublishRevisionParams, id: string, messageId: string) {
  expect(params.compose).toBeDefined();
  const rendered = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: params.compose!.payload, variables: {}, senderMode: 'bot' });
  expect(rendered.valid).toBe(true);
  await receipt(id, guildId, params.channelId, messageId, JSON.stringify({ discordPayload: rendered.discordPayload, senderMode: 'bot', messageMode: 'components_v2' }));
  return { ok: true, publication: { id, discordMessageId: messageId, channelId: params.channelId } };
}
function publishCompanion(fetcher: FetchLike) {
  return publishCreatorHubCompanion(env, { ...actor, guildId, version: 1, expectedPublicationId: 'old-post',
    appOrigin: 'https://intendant.example', fetcher });
}
function pairedFetch() {
  return vi.fn<FetchLike>(async (raw, init) => {
    const url = String(raw);
    const target = url.split('/').at(-1), dest = url.split('/').at(-3);
    if (init?.method === 'GET') return Response.json({ id: target, channel_id: dest, author: { id: bot }, pinned: false });
    if (init?.method === 'PATCH') return Response.json({ id: target, channel_id: dest });
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    throw Error('Unexpected request ' + url);
  });
}
it('posts the companion once in the original channel and patches the primary only after linking', async () => {
  await addCompanionProfiles();
  const fetcher = pairedFetch();
  publish.mockImplementationOnce((params: PublishRevisionParams) => {
    expect(params.channelId).toBe(oldChannel);
    return storePairSend(params, 'companion-post', attachedId);
  });
  expect(await publishCompanion(fetcher)).toEqual({ ok: true });
  expect(await publishCompanion(fetcher)).toEqual({ ok: true });
  expect(await readCreatorHubRefresh(env.DB, guildId)).toMatchObject({
    publicationId: 'old-post', companionMessageUrl: 'https://discord.com/channels/' + guildId + '/' + oldChannel + '/' + attachedId, companionActivationPending: true,
  });
  expect(await updateBoundCreatorHub(env, guildId, 1, fetcher)).toBe('updated');
  const state = await readCreatorHubRefresh(env.DB, guildId);
  expect(state).not.toHaveProperty('companionActivationPending');
  expect(state?.publicationId).toBe('old-post');
  expect(publish).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET', 'PATCH']);
});
it('posts both replacement messages before deleting either previous message', async () => {
  await addCompanionProfiles();
  const fetcher = pairedFetch();
  publish.mockImplementationOnce((params: PublishRevisionParams) => storePairSend(params, 'companion-post', attachedId));
  expect(await publishCompanion(fetcher)).toEqual({ ok: true });
  publish.mockClear().mockImplementation((params: PublishRevisionParams) => params.compose!.key.endsWith('_companion')
    ? storePairSend(params, 'replacement-extra', nextCompanionId) : storePairSend(params, 'replacement-main', newMessage));
  fetcher.mockClear();
  expect(await replace(fetcher)).toEqual({ ok: true, retired: true, cleanupPending: false });
  expect(fetcher.mock.calls.map(([url, init]) => init?.method + ':' + String(url).split('/').at(-1))).toEqual([
    'GET:' + newMessage, 'GET:' + nextCompanionId, 'GET:' + attachedId, 'DELETE:' + attachedId, 'GET:' + oldMessage, 'DELETE:' + oldMessage,
  ]);
  expect(await readCreatorHubRefresh(env.DB, guildId)).toMatchObject({ publicationId: 'replacement-main',
    companionMessageUrl: 'https://discord.com/channels/' + guildId + '/' + channel + '/' + nextCompanionId });
  expect(await oldStatus()).toBe('deleted');
});
it('never deletes the previous Hub when the second replacement post fails', async () => {
  await addCompanionProfiles();
  const fetcher = pairedFetch();
  publish.mockImplementationOnce((params: PublishRevisionParams) => storePairSend(params, 'replacement-main', newMessage))
    .mockResolvedValueOnce({ ok: false, status: 502, code: 'SEND_FAILED', error: 'No confirmation' });
  expect(await replace(fetcher)).toMatchObject({ ok: false, status: 502 });
  expect(await readCreatorHubRefresh(env.DB, guildId)).toMatchObject({ publicationId: 'old-post' });
  expect(await oldStatus()).toBe('sent');
  expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET']);
});
