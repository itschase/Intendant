import { sqliteD1 } from './sqlite-d1';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { socialMessagePreset } from '../shared/social-alert-message';
import { applyNetworkChange } from '../worker/lib/network-console';
import { prepareSocialAlertMessage, saveSocialMessageSnapshot } from '../worker/lib/social-message-store';
import { dispatchNormalizedSocialEvent, type NormalizedSocialEvent } from '../worker/lib/social-providers';
import { handleNetworkSocialDestinations } from '../worker/routes/network-social-alerts';
import type { DiscordPartialGuild, Env } from '../worker/types';

const sourceGuild = '170000000000000101';
const destA = '170000000000000102';
const destB = '170000000000000103';
const stranger = '170000000000000104';
const channelA = '170000000000000201';
const channelB = '170000000000000202';
const channelSource = '170000000000000203';
const roleA = '170000000000000301';
const roleB = '170000000000000302';
const parentId = 'srule_12345678-1234-4234-8234-123456789abc';
const url = 'https://intendant.test/api/guilds/' + sourceGuild + '/social/rules/' + parentId + '/network-destinations';

const { authorize, check, discordContext, publish } = vi.hoisted(() => ({
  authorize: vi.fn(), check: vi.fn(), discordContext: vi.fn(), publish: vi.fn(),
}));
vi.mock('../worker/routes/auth', () => ({
  resolveAuthenticatedSession: async () => ({
    session: { user_id: '170000000000000111', csrf_token_hash: await (await import('../worker/lib/crypto')).sha256Hex('fixture-network-csrf-token') },
  }),
}));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: authorize }));
vi.mock('../worker/lib/discord-api', async (importActual) => ({
  ...await importActual<typeof import('../worker/lib/discord-api')>(),
  inspectBotInstallation: check,
  fetchDiscordGuildLiveContext: discordContext,
}));
vi.mock('../worker/lib/publisher', async importActual => ({
  ...await importActual<typeof import('../worker/lib/publisher')>(),
  publishTemplateRevisionToDiscord: publish,
}));

const guild = (id: string, permissions = '8'): DiscordPartialGuild => ({ id, name: 'Fixture ' + id.slice(-3), icon: null, owner: false, permissions });
function auth(permissions = '8', targetPermissions = '8') {
  authorize.mockResolvedValue({ ok: true, guild: guild(sourceGuild, permissions), reason: 'administrator',
    liveGuilds: [guild(sourceGuild, permissions), guild(destA, targetPermissions), guild(destB), guild(stranger)],
  });
}
function options(target: string) {
  const id = target === destA ? channelA : channelB;
  const role = target === destA ? roleA : roleB;
  const adminRole = '170000000000000310';
  return {
    guild: { ...guild(target), owner_id: '170000000000000112', roles: [{ id: target, name: '@everyone', permissions: '0', position: 0 },
      { id: role, name: 'Alerts', permissions: '0', color: 0, position: 1 },
      { id: adminRole, name: 'Intendant', permissions: '8', position: 2 }],
    },
    channels: [{ id, name: 'announcements', type: 0, permission_overwrites: [] }],
    botMember: { user: { id: '170000000000000113' }, roles: [adminRole] },
    viewerMember: null,
  };
}
const request = (method = 'GET', body?: object, query = '') => new Request(url + query, {
  method,
  ...(body ? { body: JSON.stringify(body), headers: { Origin: 'https://intendant.test', 'x-csrf-token': 'fixture-network-csrf-token' } } : {}),
});

let fixture: ReturnType<typeof sqliteD1>;
let db: D1Database;
let env: Env;
beforeAll(async () => {
  fixture = sqliteD1();
  db = fixture.db;
  env = { DB: db, APP_ORIGIN: 'https://intendant.test', REQUIRE_BOT_ADMINISTRATOR: 'true' } as Env;
  const now = '2026-01-01T00:00:00.000Z';
  await db.prepare(`INSERT INTO guilds(id,name,created_at,updated_at) VALUES(?,?,?,?)`).bind(sourceGuild, 'Source', now, now).run();
  await db.prepare(`INSERT INTO social_sources(id,provider,external_id,handle,display_name,canonical_url,created_at,updated_at)
    VALUES('test-src','rss','feed','feed','Feed','https://example.test/rss',?,?)`).bind(now, now).run();
  await applyNetworkChange(db, sourceGuild, 'Source', { action: 'save', name: 'Fixture Network' });
  for (const peer of [destA, destB]) {
    await applyNetworkChange(db, sourceGuild, 'Source', { action: 'invite', peerGuildId: peer });
    await applyNetworkChange(db, peer, 'Peer', { action: 'accept', direction: 'inbound', otherGuildId: sourceGuild });
  }
  const message = prepareSocialAlertMessage(socialMessagePreset('rss'), 'rss');
  const snapshot = await saveSocialMessageSnapshot(db, {
    guildId: sourceGuild, ruleId: parentId, draft: message.draft, vars: message.vars,
    mode: 'components_v2', actorId: 'fixture', now,
  });
  await db.prepare(`INSERT INTO social_alert_rules(id,guild_id,source_id,provider,name,channel_id,channel_name,template_id,revision_id,sender_mode,
    cooldown_seconds,created_by_user_id,updated_by_user_id,created_at,updated_at)
    VALUES(?,?,'test-src','rss','Feed Alert',?,'source',?,?,'bot',0,'fixture','fixture',?,?)`)
    .bind(parentId, sourceGuild, channelSource, snapshot.templateId, snapshot.revisionId, now, now).run();
  check.mockResolvedValue({ installationStatus: 'installed', hasAdministratorGrant: true });
  discordContext.mockImplementation(async (_env, id: string) => options(id));
}, 20_000);
afterAll(() => { fixture?.close(); });

function makeEvent(id: string): NormalizedSocialEvent {
  return { provider: 'rss', externalSourceId: 'feed', sourceHandle: 'feed', externalEventId: id,
    dedupeKey: 'rss:event:' + id, eventType: 'post', title: 'Fixture article', summary: '', category: '',
    authorName: 'Fixture', authorAvatarUrl: '', url: 'https://example.test/article', thumbnailUrl: '', imageUrl: '',
    occurredAt: new Date(Date.now() + 10_000).toISOString() };
}

it('requires live admin on both sides, uses target-specific choices, and deduplicates independent sends', async () => {
  const send = (req: Request) => handleNetworkSocialDestinations(req, env, sourceGuild, parentId);
  auth('32');
  expect((await send(request())).status).toBe(403);
  auth('8', '32');
  const workspace = await (await send(request())).json() as { servers: Array<{id: string}> };
  expect(workspace.servers.map(r => r.id)).toEqual([destB]);
  expect((await send(request('POST', { enabled: true, guildId: destA, channelId: channelA, roleIds: [roleA] }))).status).toBe(403);
  auth();
  expect((await send(request('GET', undefined, '?guildId=' + stranger))).status).toBe(409);
  expect((await send(request('POST', { enabled: true, guildId: destA, channelId: channelB, roleIds: [roleA] }))).status).toBe(403);
  expect((await send(request('POST', { guildId: destA, oversized: 'x'.repeat(2048) }))).status).toBe(413);
  expect((await send(request('POST', { enabled: true, guildId: destA, channelId: channelA, roleIds: [roleB] }))).status).toBe(400);
  expect((await send(request('POST', { enabled: true, guildId: destA, channelId: channelA, roleIds: [destA] }))).status).toBe(400);
  for (const [guildId, channelId, roleId] of [[destA, channelA, roleA], [destB, channelB, roleB]]) {
    const result = await send(request('POST', { enabled: true, guildId, channelId, roleIds: [roleId] }));
    expect(await result.json()).toEqual({ guildId, ruleId: expect.stringMatching(/^srule_/), channelId, channelName: 'announcements', roleIds: [roleId], enabled: true });
  }
  const stored = await db.prepare('SELECT enabled, network_enabled FROM social_alert_rules WHERE network_source_rule_id = ? ORDER BY guild_id')
    .bind(parentId).all();
  expect(stored.results).toEqual([{ enabled: 0, network_enabled: 1 }, { enabled: 0, network_enabled: 1 }]);

  // Stub only the Discord send, and invoke the live membership check the publisher uses.
  let networkInFlight = 0;
  let peakNetworkInFlight = 0;
  publish.mockImplementation(async (params) => {
    if (params.verifyDestination) {
      expect(await params.verifyDestination()).toBe(true);
      networkInFlight++;
      peakNetworkInFlight = Math.max(peakNetworkInFlight, networkInFlight);
      await new Promise(resolve => setTimeout(resolve, 5));
      networkInFlight--;
    }
    return { ok: true, publication: { id: 'publication-' + params.guildId, discordMessageId: params.channelId } };
  });
  const dispatch = (event: NormalizedSocialEvent) => dispatchNormalizedSocialEvent({ env, fetcher: fetch, appOrigin: 'https://intendant.test', sourceId: 'test-src', event });
  const newEvent = makeEvent('event-1');
  expect((await dispatch(newEvent)).results).toHaveLength(3);
  expect(publish.mock.calls.map(([p]) => ({ channel: p.channelId, roles: p.allowedRoleIds }))).toEqual(expect.arrayContaining([
    { channel: channelSource, roles: [] }, { channel: channelA, roles: [roleA] }, { channel: channelB, roles: [roleB] },
  ]));
  expect((await dispatch(newEvent)).results.every(r => r.deduplicated)).toBe(true);
  expect(publish).toHaveBeenCalledTimes(3);
  expect(peakNetworkInFlight).toBe(2);

  check.mockImplementation(async (_env, guildId: string) => ({
    installationStatus: 'installed', hasAdministratorGrant: guildId !== destB,
  }));
  const mixed = makeEvent('permission-drift');
  const mixedResults = (await dispatch(mixed)).results;
  expect(mixedResults).toEqual(expect.arrayContaining([
    expect.objectContaining({ guildId: sourceGuild, status: 'sent' }),
    expect.objectContaining({ guildId: destA, status: 'sent' }),
    expect.objectContaining({ guildId: destB, status: 'blocked_permissions' }),
  ]));
  const blockedReceipt = await db.prepare(`SELECT d.status FROM social_alert_deliveries d
    JOIN social_alert_rules r ON r.id = d.rule_id WHERE d.guild_id = ? AND r.network_source_rule_id = ?
    AND d.status = 'blocked_permissions'`).bind(destB, parentId).first();
  expect(blockedReceipt).toEqual({ status: 'blocked_permissions' });
  const statuses = await (await send(request())).json();
  expect(statuses).toMatchObject({ destinations: expect.arrayContaining([
    expect.objectContaining({ guildId: destA, latest: { status: 'sent', at: expect.any(String) } }),
    expect.objectContaining({ guildId: destB, latest: { status: 'blocked_permissions', at: expect.any(String) } }),
  ]) });
  auth('8', '32');
  const restricted = await (await send(request())).json() as { destinations: Array<{ guildId: string }> };
  expect(restricted.destinations.map(destination => destination.guildId)).toEqual([destB]);
  auth();
  expect((await dispatch(mixed)).results.every(r => r.deduplicated)).toBe(true);
  check.mockResolvedValue({ installationStatus: 'installed', hasAdministratorGrant: true });

  publish.mockImplementationOnce(async () => { throw new Error('fixture primary receipt failure'); });
  expect((await dispatch(makeEvent('primary-failure'))).results).toEqual(expect.arrayContaining([
    expect.objectContaining({ guildId: sourceGuild, status: 'ambiguous' }),
    expect.objectContaining({ guildId: destA, status: 'sent' }),
    expect.objectContaining({ guildId: destB, status: 'sent' }),
  ]));

  // If a local rule is added later, it wins rather than double-pinging the channel.
  await db.prepare(`INSERT INTO social_alert_rules (id,guild_id,source_id,provider,name,channel_id,channel_name,template_id,revision_id,sender_mode,
    cooldown_seconds,created_by_user_id,updated_by_user_id,created_at,updated_at)
    SELECT 'duplicate-native',?,source_id,provider,name,?,'announcements',template_id,revision_id,sender_mode,
      0,'fixture','fixture',created_at,updated_at FROM social_alert_rules WHERE id=?`).bind(destB, channelB, parentId).run();
  const dupe = await send(request('POST', { enabled: true, guildId: destB, channelId: channelB, roleIds: [roleB] }));
  expect(await dupe.json()).toMatchObject({ code: 'NETWORK_DESTINATION_CONFLICT' });
  const dupeAttempt = await dispatch(makeEvent('event-with-native-duplicate'));
  expect(dupeAttempt.results.filter(r => r.guildId === destB).map(r => r.ruleId)).toEqual(['duplicate-native']);
  await db.prepare("DELETE FROM social_alert_rules WHERE id='duplicate-native'").run();
  const laterEvent = makeEvent('event-2');
  await applyNetworkChange(db, destA, 'Peer', { action: 'pause', direction: 'inbound', otherGuildId: sourceGuild });
  const attempts = await dispatch(laterEvent);
  expect(attempts.results.map(r => r.guildId).sort()).toEqual([sourceGuild, destB]);
  await applyNetworkChange(db, sourceGuild, 'Source', { action: 'resume', direction: 'outbound', otherGuildId: destA });
  await applyNetworkChange(db, destA, 'Peer', { action: 'accept', direction: 'inbound', otherGuildId: sourceGuild });
  expect((await dispatch(makeEvent('event-3'))).results.map(r => r.guildId).sort()).toEqual([sourceGuild, destB]);
  const paused = await send(request('POST', { enabled: false, guildId: destB, channelId: channelB, roleIds: [roleB] }));
  expect(await paused.json()).toMatchObject({ enabled: false });
  expect((await dispatch(makeEvent('event-3-paused'))).results.map(r => r.guildId)).toEqual([sourceGuild]);
  await db.prepare('UPDATE social_alert_rules SET enabled = 0 WHERE id = ?').bind(parentId).run();
  expect((await dispatch(makeEvent('event-4'))).results.map(r => r.status)).toEqual(['paused']);
});
