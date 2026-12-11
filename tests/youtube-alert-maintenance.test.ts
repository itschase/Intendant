import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { acknowledgeYouTubeLease, runYouTubeAlerts } from '../worker/lib/youtube-alert-maintenance';
import type { Env } from '../worker/types';
import type { FetchLike } from '../worker/lib/discord-api';

const { send, uploads } = vi.hoisted(() => ({ send: vi.fn(), uploads: vi.fn() }));
vi.mock('../worker/lib/social-providers', () => ({ dispatchNormalizedSocialEvent: send }));
vi.mock('../worker/lib/youtube-uploads', () => ({
  getYouTubeRecentUploads: uploads,
  eventForPastYouTubeUpload: (video: { id: string }) => ({ externalEventId: video.id, dedupeKey: 'youtube:upload:' + video.id }),
}));

const channel = 'UCcYldYjVvGColQr1oyatDsA';
const now = Date.UTC(2026, 11, 8, 23, 30);
const iso = (n = now) => new Date(n).toISOString();
let mf: Miniflare;
let env: Env;

beforeAll(async () => {
  mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: ['DB'] });
  const db = await mf.getD1Database('DB') as unknown as D1Database;
  env = { DB: db, APP_ORIGIN: 'https://intendant.test', YOUTUBE_PUBSUB_SECRET: 'test-secret' } as Env;
  await db.batch([
    db.prepare('CREATE TABLE social_sources(id TEXT,provider TEXT,external_id TEXT,handle TEXT,subscription_id TEXT,subscription_status TEXT,lease_expires_at TEXT,last_checked_at TEXT,last_error TEXT,updated_at TEXT,metadata_json TEXT)'),
    db.prepare('CREATE TABLE social_alert_rules(id TEXT,guild_id TEXT,source_id TEXT,provider TEXT,enabled INTEGER,event_types_json TEXT,created_at TEXT,channel_id TEXT,thread_id TEXT,network_source_rule_id TEXT,network_owner_guild_id TEXT,network_enabled INTEGER DEFAULT 0,network_configured_at TEXT)'),
    db.prepare('CREATE TABLE server_networks(owner_guild_id TEXT)'),
    db.prepare('CREATE TABLE server_network_peers(owner_guild_id TEXT,peer_guild_id TEXT,state TEXT)'),
    db.prepare('CREATE TABLE social_provider_events(id TEXT,external_event_id TEXT)'),
    db.prepare('CREATE TABLE social_alert_deliveries(rule_id TEXT,guild_id TEXT,provider_event_id TEXT,publication_id TEXT,dedupe_key TEXT)'),
    db.prepare('CREATE TABLE embed_publications(id TEXT,guild_id TEXT,is_test INTEGER,status TEXT)'),
    db.prepare("INSERT INTO social_sources VALUES ('s','youtube',?,'@source',NULL,'pending',NULL,NULL,NULL,NULL,'{}')").bind(channel),
    db.prepare("INSERT INTO social_alert_rules(id,guild_id,source_id,provider,enabled,event_types_json,created_at) VALUES ('active','g','s','youtube',1,'[\"upload\"]',?), ('paused','g','s','youtube',0,'[\"upload\"]',?), ('new','g','s','youtube',1,'[\"upload\"]',?)").bind(iso(now-86_400_000), iso(now-86_400_000), iso(now)),
    db.prepare("INSERT INTO social_provider_events VALUES ('e','already-posted')"),
    db.prepare("INSERT INTO social_alert_deliveries VALUES ('active','g','e','p','manual-resend-key')"),
    db.prepare("INSERT INTO embed_publications VALUES ('p','g',0,'sent')"),
  ]);
});
afterAll(async () => { await mf?.dispose(); });

it('registers pending sources and catches up one genuine recent upload without reposting or notifying paused and newly created alerts', async () => {
  const fetcher = vi.fn<FetchLike>(async (input, init) => {
    expect(String(input)).toBe('https://pubsubhubbub.appspot.com/subscribe');
    expect(init?.method).toBe('POST');
    const payload = init?.body as URLSearchParams;
    expect(payload.get('hub.topic')).toContain(channel);
    expect(payload.get('hub.secret')).toBe('test-secret');
    expect(payload.get('hub.callback')).toMatch(/^https:\/\/intendant.test\/api\/webhooks\/youtube\?lease=/);
    return new Response(null, { status: 202 });
  });
  uploads.mockResolvedValue([
    { id: 'new-upload', publishedAt: iso(now - 20 * 60_000) },
    { id: 'already-posted', publishedAt: iso(now - 25 * 60_000) },
    { id: 'historical', publishedAt: iso(now - 4 * 60 * 60_000) },
  ]);
  send.mockResolvedValue({ results: [{ status: 'sent' }] });
  expect(await runYouTubeAlerts(env, fetcher, now)).toEqual({ checked: 1, sent: 1 });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    targetRuleId: 'active', sourceTransport: 'feed', event: { externalEventId: 'new-upload', dedupeKey: 'youtube:upload:new-upload' },
  }));
  expect(await runYouTubeAlerts(env, fetcher, now)).toEqual({ checked: 0, sent: 0 });
  const row = await env.DB.prepare("SELECT subscription_id,subscription_status FROM social_sources WHERE id='s'").first<{ subscription_id: string; subscription_status: string }>();
  expect(row?.subscription_status).toBe('pending');
  expect(await acknowledgeYouTubeLease(env, channel, '00000000-0000-4000-8000-000000000001', 'subscribe', '432000', now)).toBe(false);
  expect(await acknowledgeYouTubeLease(env, channel, row!.subscription_id, 'subscribe', '432000', now)).toBe(true);
  const lease = await env.DB.prepare("SELECT subscription_status,lease_expires_at FROM social_sources WHERE id='s'").first();
  expect(lease).toEqual({ subscription_status: 'active', lease_expires_at: iso(now + 5 * 86_400_000) });
  expect(await runYouTubeAlerts(env, fetcher, now + 5 * 60_000)).toEqual({ checked: 0, sent: 0 });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
