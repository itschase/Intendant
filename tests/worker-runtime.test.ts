import { announcementReceiptLookupSql } from '../worker/routes/announcements';
import { solidPng } from './banner-png-fixture';
import { decodeBannerWebp } from './banner-webp-helpers';
import type { FetchLike } from '../worker/lib/discord-api';
import type { SocialDeliveryPage, YouTubeUploadSendResult } from '../shared/types';
import fs from 'node:fs';
import path from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { persistCommunityMemberEvent } from '../worker/routes/community-ingest';
import { communityAnnouncementCron, communityMaintenanceCron, createWorkerHandler, scheduledTasksCron } from '../worker/index';
import { communityInboxRetentionMs, deriveCommunityGuildKey, signCommunityEvent } from '../shared/community-ingest-auth';
import { createCommunityIntakeDelivery } from '../shared/community-gateway-adapters';
import { runGatewayCompanion } from '../shared/community-gateway-companion';
import type { GatewayCheckpoint } from '../shared/community-gateway';
import { statsDayMs, statsHourMs, statsRetentionDays } from '../shared/community-stats';
import { normalizeCommunityDispatch } from '../shared/community-events';
import { enqueueSubjectAnnouncements } from '../worker/lib/announcement-queue';
import { runAnnouncementTick } from '../worker/lib/announcement-tick';
import { createDiscordBotMessage } from '../worker/lib/discord-api';
import { ensureStarterTemplatesForGuild } from '../worker/lib/embeds-store';
import type { Env } from '../worker/types';
import { announcementHistoryCursorHeader, announcementReceiptLookupHeader, encodeAnnouncementHistoryCursor, type AnnouncementHistoryCursor } from '../shared/announcement-history';

const ALDER_ID = '100000000000000001';
const BIRCH_ID = '200000000000000002';
const FORGED_ID = '999999999999999999';

async function generateEd25519Keypair() {
  const keyPair = (await crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;

  const rawPub = new Uint8Array(
    (await crypto.subtle.exportKey('raw', keyPair.publicKey)) as ArrayBuffer,
  );
  const publicKeyHex = Array.from(rawPub, (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

  return { keyPair, publicKeyHex };
}

async function signDiscordRequest(
  privateKey: CryptoKey,
  timestamp: string,
  bodyText: string,
): Promise<string> {
  const tsBytes = new TextEncoder().encode(timestamp);
  const bodyBytes = new TextEncoder().encode(bodyText);
  const payload = new Uint8Array(tsBytes.byteLength + bodyBytes.byteLength);
  payload.set(tsBytes, 0);
  payload.set(bodyBytes, tsBytes.byteLength);
  const sig = await crypto.subtle.sign('Ed25519', privateKey, payload);
  return Array.from(new Uint8Array(sig), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

function makeEncryptionKeyBase64(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

function extractCookies(response: Response): Record<string, string> {
  const result: Record<string, string> = {};
  const headers = response.headers as unknown as {
    getSetCookie?: () => string[];
  };
  const setCookies = headers.getSetCookie ? headers.getSetCookie() : [];
  for (const raw of setCookies) {
    const firstPart = raw.split(';')[0];
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      result[firstPart.slice(0, eqIdx).trim()] = decodeURIComponent(
        firstPart.slice(eqIdx + 1).trim(),
      );
    }
  }
  return result;
}

describe('Worker runtime integration with D1 (Miniflare)', () => {
  let mf: Miniflare;
  let db: D1Database;
  let publicKeyHex: string;
  let privateKey: CryptoKey;
  let env: Env;
  let nowMs: number;

  // Configurable mock Discord state per test
  let userAGuilds: Array<{
    id: string;
    name: string;
    icon: string | null;
    owner: boolean;
    permissions: string;
  }>;
  let userBGuilds: Array<{
    id: string;
    name: string;
    icon: string | null;
    owner: boolean;
    permissions: string;
  }>;
  let discordGuildsStatus: number;
  let botGuildStatusOverride: number | null;
  let botChannelsStatusOverride: number | null;
  let botInstalledGuildIds: Set<string>;
  let botGuildFetchCount: number;
  let botHasAdmin: boolean;
  let botRolePosition: number;
  let discordAuditLogStatusOverride: number | null;
  let membersListStatusOverride: number | null;
  let channelMessageStatusOverride: number | null;
  let channelMessagePostCount: number;
  let deletedChannelMessages: string[];
  let channelMessageDeleteErrorCode: number | null;
  let channelMessageEditCount: number;
  let lastChannelMessageEdit: { channel: string; id: string; payload: Record<string, unknown> } | null;
  let webhookPostCount: number;
  let webhookEditCount: number;
  let webhookGuildOverride: string | null;
  let lastPostedChannelMessageBody: Record<string, unknown> | null;
  let lastPostedChannelAttachment: File | null;
  let lastPostedWebhookBody: Record<string, unknown> | null;
  let mockBotProfileByGuild: Record<
    string,
    { nick: string | null; bio: string | null; avatar: string | null; banner: string | null }
  >;

  const mockFetcher: typeof fetch = async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    const authHeader = headers.get('authorization') ?? '';

    if (url === 'https://discord.com/api/v10/oauth2/token') {
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      const params = new URLSearchParams(bodyText);
      const code = params.get('code');
      const token =
        code === 'code-user-a' ? 'oauth-token-user-a' : 'oauth-token-user-b';
      return new Response(
        JSON.stringify({
          access_token: token,
          refresh_token: 'refresh-token-example',
          expires_in: 3600,
          scope: 'identify guilds',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url === 'https://discord.com/api/v10/users/@me') {
      const isUserA = authHeader === 'Bearer oauth-token-user-a';
      return new Response(
        JSON.stringify(
          isUserA
            ? { id: '500000000000000001', username: 'alice_alder', global_name: 'Alice' }
            : { id: '500000000000000002', username: 'bob_birch', global_name: 'Bob' },
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.startsWith('https://discord.com/api/v10/users/@me/guilds')) {
      if (authHeader === 'Bot synthetic-bot-token') {
        const after = new URL(url).searchParams.get('after');
        return Response.json([...botInstalledGuildIds].filter((id) => !after || id > after).map((id) => ({ id })));
      }
      if (discordGuildsStatus !== 200) {
        return new Response(JSON.stringify({ message: 'Discord status error' }), {
          status: discordGuildsStatus,
        });
      }
      const isUserA = authHeader === 'Bearer oauth-token-user-a';
      return new Response(JSON.stringify(isUserA ? userAGuilds : userBGuilds), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const botGuildMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/guilds\/(\d+)$/,
    );
    if (botGuildMatch) {
      botGuildFetchCount += 1;
      if (botGuildStatusOverride !== null) {
        return new Response(
          JSON.stringify({ message: 'Mocked guild status error' }),
          {
            status: botGuildStatusOverride,
            headers:
              botGuildStatusOverride === 429 ? { 'Retry-After': '12' } : undefined,
          },
        );
      }
      const guildId = botGuildMatch[1];
      if (!botInstalledGuildIds.has(guildId)) {
        return new Response(JSON.stringify({ message: 'Unknown Guild' }), {
          status: 404,
        });
      }
      return new Response(
        JSON.stringify({
          id: guildId,
          name: guildId === ALDER_ID ? 'Alder Staging' : 'Birch Staging',
          icon: null,
          owner_id: guildId === ALDER_ID ? '500000000000000001' : '500000000000000009',
          roles: [
            {
              id: guildId,
              name: '@everyone',
              permissions: String(1n << 10n), // VIEW_CHANNEL
              position: 0,
            },
            {
              id: `${guildId.slice(0, 15)}101`,
              name: 'Event Crew',
              permissions: '0',
              position: 1,
            },
            {
              id: `${guildId.slice(0, 15)}102`,
              name: 'Intendant',
              permissions: String((1n << 10n) | (1n << 28n) | (botHasAdmin ? 8n : 0n)),
              position: botRolePosition,
              managed: true,
              tags: { bot_id: '111111111111111111' },
            },
            {
              id: `${guildId.slice(0, 15)}103`,
              name: 'Community Admin',
              permissions: String(1n << 3n), // ADMINISTRATOR
              position: 3,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const botMemberMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/guilds\/(\d+)\/members\/111111111111111111$/,
    );
    if (botMemberMatch) {
      const guildId = botMemberMatch[1];
      const profile = mockBotProfileByGuild[guildId] ?? {
        nick: null,
        bio: null,
        avatar: null,
        banner: null,
      };
      return new Response(
        JSON.stringify({
          user: { id: '111111111111111111', username: 'intendant' },
          roles: [`${guildId.slice(0, 15)}102`],
          permissions: String((1n << 10n) | (1n << 16n) | (1n << 28n)),
          nick: profile.nick,
          bio: profile.bio,
          avatar: profile.avatar,
          banner: profile.banner,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const activeThreadsMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/guilds\/(\d+)\/threads\/active$/,
    );
    if (activeThreadsMatch) {
      return new Response(JSON.stringify({ threads: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const channelsMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/guilds\/(\d+)\/channels$/,
    );
    if (channelsMatch) {
      if (botChannelsStatusOverride !== null) {
        return new Response(JSON.stringify({ message: 'Channel error' }), {
          status: botChannelsStatusOverride,
        });
      }
      const guildId = channelsMatch[1];
      return new Response(
        JSON.stringify([
          {
            id: `${guildId.slice(0, 15)}901`,
            name: 'general',
            type: 0,
            permission_overwrites: [
              {
                id: `${guildId.slice(0, 15)}101`,
                type: 0,
                allow: String(1n << 11n),
                deny: '0',
              },
            ],
          },
          {
            id: `${guildId.slice(0, 15)}902`,
            name: 'secret-staff-lounge',
            type: 0,
            permission_overwrites: [
              {
                id: guildId, // deny @everyone
                type: 0,
                allow: '0',
                deny: String(1n << 10n),
              },
              {
                id: `${guildId.slice(0, 15)}103`, // allow Community Admin only
                type: 0,
                allow: String(1n << 10n),
                deny: '0',
              },
              {
                id: `${guildId.slice(0, 15)}101`,
                type: 0,
                allow: String(1n << 11n),
                deny: '0',
              },
            ],
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const auditLogsMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/guilds\/(\d+)\/audit-logs/,
    );
    if (auditLogsMatch) {
      if (discordAuditLogStatusOverride !== null) {
        return new Response(JSON.stringify({ message: 'Missing Permissions' }), {
          status: discordAuditLogStatusOverride,
        });
      }
      return new Response(
        JSON.stringify({
          audit_log_entries: [
            {
              id: '880000000000000001',
              action_type: 31,
              user_id: '500000000000000001',
              target_id: '111111111111111111',
              reason: 'Updated bot role hierarchy',
              changes: [{ key: 'permissions', old_value: '8192', new_value: '8' }, { key: 'name', old_value: 'Old synthetic role' }],
            },
          ],
          users: [
            {
              id: '500000000000000001',
              username: 'alice_alder',
              global_name: 'Alice',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const membersListMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/guilds\/(\d+)\/members(?:\?|$)/,
    );
    if (membersListMatch) {
      const guildId = membersListMatch[1];
      if (membersListStatusOverride !== null) {
        return new Response(JSON.stringify({ message: 'Missing Access' }), {
          status: membersListStatusOverride,
        });
      }
      return new Response(
        JSON.stringify([
          {
            user: { id: '500000000000000001', username: 'alice_alder', global_name: 'Alice' },
            roles: [`${guildId.slice(0, 15)}101`],
            joined_at: '2026-01-10T00:00:00Z',
          },
          {
            user: { id: '111111111111111111', username: 'intendant', global_name: 'Intendant', bot: true },
            roles: [`${guildId.slice(0, 15)}102`],
            joined_at: '2026-02-01T00:00:00Z',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const patchSelfMemberMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/guilds\/(\d+)\/members\/@me$/,
    );
    if (patchSelfMemberMatch && init?.method === 'PATCH') {
      const guildId = patchSelfMemberMatch[1];
      const parsed = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
        nick?: string | null;
        bio?: string | null;
        avatar?: string | null;
        banner?: string | null;
      };
      const prev = mockBotProfileByGuild[guildId] ?? {
        nick: null,
        bio: null,
        avatar: null,
        banner: null,
      };
      const next = {
        nick: parsed.nick !== undefined ? parsed.nick : prev.nick,
        bio: parsed.bio !== undefined ? parsed.bio : prev.bio,
        avatar:
          parsed.avatar === null
            ? null
            : parsed.avatar !== undefined
              ? 'mock_bot_avatar_hash'
              : prev.avatar,
        banner:
          parsed.banner === null
            ? null
            : parsed.banner !== undefined
              ? 'mock_bot_banner_hash'
              : prev.banner,
      };
      mockBotProfileByGuild[guildId] = next;
      return new Response(JSON.stringify(next), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const viewerMemberMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/guilds\/(\d+)\/members\/(\d+)$/,
    );
    if (viewerMemberMatch) {
      const guildId = viewerMemberMatch[1];
      return new Response(
        JSON.stringify({
          user: { id: viewerMemberMatch[2], username: 'alice_alder', global_name: 'Alice' },
          roles: [`${guildId.slice(0, 15)}101`], // Event Crew only
          joined_at: '2026-01-10T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const createManagedHookMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/channels\/(\d+)\/webhooks$/,
    );
    if (createManagedHookMatch && init?.method === 'POST') {
      const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as { name?: string };
      return new Response(
        JSON.stringify({
          id: '881122334455667788',
          name: body.name ?? 'Intendant Relay',
          channel_id: createManagedHookMatch[1],
          guild_id: ALDER_ID,
          avatar: null,
          token: 'super-secret-managed-webhook-token',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const verifyWebhookMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/webhooks\/(\d+)\/([^/?]+)$/,
    );
    if (verifyWebhookMatch && (!init?.method || init.method === 'GET')) {
      const whId = verifyWebhookMatch[1];
      const gId = whId === '881122334455667788' ? ALDER_ID : (webhookGuildOverride ?? BIRCH_ID);
      return new Response(
        JSON.stringify({
          id: whId,
          name: whId === '777777777777777777' ? 'Birch Hook' : 'Verified Relay',
          guild_id: gId,
          channel_id: `${gId.slice(0, 15)}901`,
          avatar: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (verifyWebhookMatch && init?.method === 'DELETE') {
      return new Response(null, { status: 204 });
    }

    const webhookMsgMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/webhooks\/(\d+)\/([^/?]+)(?:\?.*)?$/,
    );
    if (webhookMsgMatch && init?.method === 'POST') {
      webhookPostCount += 1;
      lastPostedWebhookBody = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>;
      return new Response(
        JSON.stringify({ id: `99100000000000000${webhookPostCount}` }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const webhookEditDelMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/webhooks\/(\d+)\/([^/]+)\/messages\/(\d+)(?:\?.*)?$/,
    );
    if (webhookEditDelMatch && init?.method === 'PATCH') {
      webhookEditCount += 1;
      return new Response(
        JSON.stringify({ id: webhookEditDelMatch[3] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (webhookEditDelMatch && init?.method === 'DELETE') {
      return new Response(null, { status: 204 });
    }

    const postChannelMsgMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/channels\/(\d+)\/messages$/,
    );
    if (postChannelMsgMatch && init?.method === 'POST') {
      channelMessagePostCount += 1;
      const form = init.body instanceof FormData ? init.body : null;
      lastPostedChannelMessageBody = JSON.parse(
        typeof init.body === 'string' ? init.body : String(form?.get('payload_json') ?? '{}'),
      ) as Record<string, unknown>;
      lastPostedChannelAttachment = form?.get('files[0]') as File | null;
      if (channelMessageStatusOverride !== null) {
        return new Response(JSON.stringify({ message: 'Mock channel delivery status' }), {
          status: channelMessageStatusOverride,
        });
      }
      return new Response(
        JSON.stringify({ id: `99000000000000000${channelMessagePostCount}` }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const editOrDeleteMsgMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/channels\/(\d+)\/messages\/(\d+)$/,
    );
    if (editOrDeleteMsgMatch && init?.method === 'PATCH') {
      channelMessageEditCount += 1;
      lastChannelMessageEdit = { channel: editOrDeleteMsgMatch[1], id: editOrDeleteMsgMatch[2],
        payload: JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown> };
      return new Response(
        JSON.stringify({ id: editOrDeleteMsgMatch[2] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (editOrDeleteMsgMatch && init?.method === 'DELETE') {
      deletedChannelMessages.push(editOrDeleteMsgMatch[2]);
      if (channelMessageDeleteErrorCode !== null) return Response.json({ code: channelMessageDeleteErrorCode }, { status: 404 });
      return new Response(null, { status: 204 });
    }

    if (url === 'https://i.ytimg.com/vi/pastClip001/maxresdefault.jpg' && init?.method === 'HEAD') {
      return new Response(null, { headers: { 'Content-Type': 'image/jpeg' } });
    }
    if (url === 'https://www.youtube.com/feeds/videos.xml?channel_id=UC1234567890abcdefghijkl') {
      return new Response('<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"><entry><yt:videoId>pastClip001</yt:videoId><yt:channelId>UC1234567890abcdefghijkl</yt:channelId><title>Recorded channel upload</title><author><name>Alder Creator</name></author><published>2026-11-01T00:00:00Z</published></entry></feed>', { headers: { 'Content-Type': 'application/atom+xml' } });
    }
    if (url === 'https://www.youtube.com/@AlderCreator' || url === 'https://www.youtube.com/channel/UC1234567890abcdefghijkl') {
      return new Response('<head><link rel="canonical" href="https://www.youtube.com/channel/UC1234567890abcdefghijkl"><meta property="og:title" content="Alder Creator"><meta property="og:image" content="https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s900-c"></head>', { headers: { 'Content-Type': 'text/html' } });
    }
    if (url === 'https://feeds.example.org/alder.xml') {
      return new Response(
        `<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <title>Alder Engineering Notes</title>
          <entry>
            <id>tag:alder.example,2026:post-101</id>
            <title>Release 2.4 Published</title>
            <link href="https://alder.example/posts/101" />
            <author><name>Alder Core</name></author>
            <summary>Summary of release 2.4 changes.</summary>
            <published>2026-12-05T10:00:00Z</published>
          </entry>
        </feed>`,
        { status: 200, headers: { 'Content-Type': 'application/atom+xml', ETag: '"alder-etag-1"' } },
      );
    }

    return new Response('Not mocked', { status: 500 });
  };

  async function signInUser(code: 'code-user-a' | 'code-user-b') {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const loginResp = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/auth/login'),
      env,
    );
    expect(loginResp.status).toBe(302);
    const location = new URL(loginResp.headers.get('location')!);
    const state = location.searchParams.get('state')!;
    const loginCookies = extractCookies(loginResp);
    expect(loginCookies.intendant_oauth_nonce).toBeTruthy();

    const callbackResp = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/auth/callback?code=${code}&state=${encodeURIComponent(state)}`,
        {
          headers: {
            Cookie: `intendant_oauth_nonce=${encodeURIComponent(loginCookies.intendant_oauth_nonce)}`,
          },
        },
      ),
      env,
    );
    expect(callbackResp.status).toBe(302);
    const sessionCookies = extractCookies(callbackResp);
    expect(sessionCookies.intendant_session).toBeTruthy();

    const sessionResp = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/auth/session', {
        headers: {
          Cookie: `intendant_session=${encodeURIComponent(sessionCookies.intendant_session)}`,
        },
      }),
      env,
    );
    const sessionJson = (await sessionResp.json()) as {
      authenticated: boolean;
      csrfToken: string;
    };
    expect(sessionJson.authenticated).toBe(true);

    return {
      sessionCookie: `intendant_session=${encodeURIComponent(sessionCookies.intendant_session)}`,
      csrfToken: sessionJson.csrfToken,
      state,
      oauthNonce: loginCookies.intendant_oauth_nonce,
    };
  }

  it('keeps recovery open, blocks features, and unlocks after Discord restores Administrator', async () => {
    const signIn = await signInUser('code-user-a');
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const call = (tail: string) => handler.fetch(new Request(
      'https://staging.example.workers.dev/api/guilds/' + ALDER_ID + tail,
      { headers: { Cookie: signIn.sessionCookie } },
    ), { ...env, REQUIRE_BOT_ADMINISTRATOR: 'true' });
    botHasAdmin = false;
    for (const tail of ['', '/issues']) expect((await call(tail)).status).toBe(200);
    for (const tail of ['/roles', '/announcements', '/creator-hub']) {
      const denied = await call(tail);
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({ code: 'BOT_ADMINISTRATOR_REQUIRED' });
    }

    const unauthorized = await handler.fetch(new Request(
      'https://staging.example.workers.dev/api/guilds/' + FORGED_ID + '/announcements',
      { headers: { Cookie: signIn.sessionCookie } },
    ), { ...env, REQUIRE_BOT_ADMINISTRATOR: 'true' });
    expect(unauthorized.status).toBe(403);
    expect(await unauthorized.json()).toMatchObject({ code: 'GUILD_ACCESS_DENIED' });
    botHasAdmin = true;
    expect((await call('/roles')).status).toBe(200);
  });

  it('answers signed /setup privately without requiring the bot to be Administrator', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const timestamp = String(Math.floor(nowMs / 1000));
    const body = JSON.stringify({ type: 2, guild_id: ALDER_ID, app_permissions: '16',
      data: { name: 'setup' }, member: { permissions: '32' } });
    const signature = await signDiscordRequest(privateKey, timestamp, body);
    const result = await handler.fetch(new Request('https://staging.example.workers.dev/interactions', {
      method: 'POST', headers: { 'x-signature-ed25519': signature, 'x-signature-timestamp': timestamp }, body,
    }), env);
    expect(await result.json()).toMatchObject({ type: 4, data: { flags: 64, content: expect.stringContaining('turn on Administrator') } });
  });

  beforeAll(async () => {
    const kp = await generateEd25519Keypair();
    publicKeyHex = kp.publicKeyHex;
    privateKey = kp.keyPair.privateKey;

    mf = new Miniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'test-db-id' },
    });
    db = (await mf.getD1Database('DB')) as unknown as D1Database;

    const migrationsDir = path.resolve(import.meta.dirname, '../migrations');
    const migrationFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of migrationFiles) {
      const migrationSql = fs.readFileSync(
        path.join(migrationsDir, file),
        'utf-8',
      );
      // Strip single-line SQL comments and split into statements cleanly for D1 exec/batch
      const cleanedSql = migrationSql
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n');
      const statements = cleanedSql
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const stmt of statements) {
        await db.prepare(stmt).run();
      }
    }

    env = {
      DB: db,
      DISCORD_CLIENT_ID: '111111111111111111',
      DISCORD_CLIENT_SECRET: 'synthetic-client-secret',
      DISCORD_PUBLIC_KEY: publicKeyHex,
      DISCORD_BOT_TOKEN: 'synthetic-bot-token',
      DISCORD_REDIRECT_URI: 'https://staging.example.workers.dev/api/auth/callback',
      APP_ORIGIN: 'https://staging.example.workers.dev',
      SESSION_SECRET: makeEncryptionKeyBase64(),
      TOKEN_ENCRYPTION_KEY: makeEncryptionKeyBase64(),
      TWITCH_EVENTSUB_SECRET: 'synthetic-twitch-eventsub-secret',
      YOUTUBE_PUBSUB_SECRET: 'synthetic-youtube-pubsub-secret',
    };
  }, 30_000); // A cold local Worker and the full migration set share the startup window.

  afterAll(async () => {
    await mf.dispose();
  });


  it('pages announcement history past a stable boundary when newer rows arrive', async () => {
    const owner=await signInUser('code-user-a');
    const manager=await signInUser('code-user-b');
    const handler=createWorkerHandler({fetcher:mockFetcher,nowMs});
    const url='https://staging.example.workers.dev/api/guilds/'+ALDER_ID+'/announcements';
    const channel='100000000000009901';
    const when=new Date(nowMs).toISOString();
    for(const guild of [ALDER_ID,BIRCH_ID]){
      await db.prepare('INSERT OR IGNORE INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guild,'History fixture',when,when).run();
      await ensureStarterTemplatesForGuild(db,{guildId:guild,guildName:'Fixture',iconHash:null,actorUserId:'fixture'});
      const revision=(await db.prepare('SELECT id, template_id FROM embed_template_revisions WHERE guild_id=? LIMIT 1').bind(guild).first<{id:string;template_id:string}>())!;
      for(const kind of ['join','boost']){
        await db.prepare(`INSERT INTO announcement_rules
          (guild_id,id,name,kind,channel_id,template_id,revision_id,published_by,published_at)
          VALUES (?,?,?,?,?,?,?,?,?)`).bind(guild,'announcement-'+kind,kind,kind,channel,revision.template_id,revision.id,'fixture',nowMs).run();
      }
    }
    async function insert(key:string,queued:number,guild=ALDER_ID,kind='join'){
      await db.prepare(`INSERT INTO announcement_deliveries
        (guild_id,rule_id,event_key,subject_id,channel_id,template_id,revision_id,queued_at)
        SELECT guild_id,id,?, 'synthetic-subject', channel_id, template_id, revision_id, ?
        FROM announcement_rules WHERE guild_id=? AND id=?`).bind(key,queued,guild,'announcement-'+kind).run();
    }
    for(let i=0;i<25;i++) await insert('event-'+String(i).padStart(2,'0'),nowMs);
    await insert('separate-rule',nowMs,ALDER_ID,'boost');
    await insert('separate-guild',nowMs,BIRCH_ID);
    const request=(historyAfter?:string,cookie=owner.sessionCookie,offset=0)=>handler.fetch(
      new Request(url+'?historyOffset='+offset,{headers:{Cookie:cookie,...historyAfter?{
        [announcementHistoryCursorHeader]:historyAfter,
      }:{}}}),env);
    const first=await request();
    expect(first.status).toBe(200);
    expect(first.headers.get('Cache-Control')).toBe('no-store');
    const firstPage=await first.json() as {recentDeliveries:AnnouncementHistoryCursor[];moreDeliveries:boolean};
    expect(firstPage.moreDeliveries).toBe(true);
    expect(firstPage.recentDeliveries.map(row=>row.event_key)).toEqual([
      'separate-rule',...Array.from({length:19},(_,i)=>'event-'+String(i).padStart(2,'0')),
    ]);
    const cursor=encodeAnnouncementHistoryCursor(firstPage.recentDeliveries[19]);
    await insert('newer-event',nowMs+1);
    const legacy=await request(undefined,owner.sessionCookie,20);
    expect(((await legacy.json()) as typeof firstPage).recentDeliveries[0].event_key).toBe('event-18');
    const next=await request(cursor,owner.sessionCookie,20);
    expect(next.status).toBe(200);
    const nextPage=await next.json() as typeof firstPage;
    expect(nextPage.moreDeliveries).toBe(false);
    expect(nextPage.recentDeliveries.map(row=>row.event_key)).toEqual(['event-19','event-20','event-21','event-22','event-23','event-24']);
    expect((await request('%XX')).status).toBe(400);
    expect((await request(cursor,manager.sessionCookie)).status).toBe(403);
    expect(channelMessagePostCount).toBe(0);
  });

  it('looks up a confirmed message only inside the indexed newest receipt window of the owner guild', async () => {
    const owner=await signInUser('code-user-a');
    const manager=await signInUser('code-user-b');
    const handler=createWorkerHandler({fetcher:mockFetcher,nowMs});
    const url='https://staging.example.workers.dev/api/guilds/'+ALDER_ID+'/announcements';
    const channel='100000000000009901';
    const receipt='100000000000009902', outside='100000000000009903', otherGuild='100000000000009904', ambiguous='100000000000009905';
    const when=new Date(nowMs).toISOString();
    for (const guild of [ALDER_ID, BIRCH_ID]) {
      await db.prepare('INSERT OR IGNORE INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guild,'Receipt fixture',when,when).run();
      await ensureStarterTemplatesForGuild(db,{guildId:guild,guildName:'Fixture',iconHash:null,actorUserId:'fixture'});
      const revision=(await db.prepare('SELECT id, template_id FROM embed_template_revisions WHERE guild_id=? LIMIT 1').bind(guild).first<{id:string;template_id:string}>())!;
      await db.prepare(`INSERT INTO announcement_rules
        (guild_id,id,name,kind,channel_id,template_id,revision_id,published_by,published_at)
        VALUES (?,?,?,?,?,?,?,?,?)`).bind(guild,'announcement-join','Welcome','join',channel,revision.template_id,revision.id,'fixture',nowMs).run();
    }
    const row=(guild:string,key:string,queued:number,id:string|null,status:string)=>db.prepare(`INSERT INTO announcement_deliveries
      (guild_id,rule_id,event_key,subject_id,channel_id,template_id,revision_id,queued_at,discord_message_id,status)
      SELECT guild_id,id,?, 'synthetic-subject',channel_id,template_id,revision_id,?,?,?
      FROM announcement_rules WHERE guild_id=? AND id='announcement-join'`).bind(key,queued,id,status,guild);
    await db.batch([
      row(ALDER_ID,'found',nowMs+101,receipt,'sent'),row(ALDER_ID,'ambiguous',nowMs+100,ambiguous,'ambiguous'),
      ...Array.from({length:99},(_,i)=>row(ALDER_ID,'entry-'+i,nowMs+i,null,'pending')),
      row(ALDER_ID,'too-old',nowMs-1,outside,'sent'),row(BIRCH_ID,'other-server',nowMs+102,otherGuild,'sent'),
    ]);
    const request=(id:string,cookie=owner.sessionCookie)=>handler.fetch(new Request(url,{
      headers:{Cookie:cookie,[announcementReceiptLookupHeader]:id},
    }),env);
    const found=await request(receipt);
    expect(found.status).toBe(200);
    expect(found.headers.get('Cache-Control')).toBe('no-store');
    expect(await found.json()).toEqual({receipt:{rule_id:'announcement-join',channel_id:channel,queued_at:nowMs+101,discord_message_id:receipt}});
    for (const id of [outside,otherGuild,ambiguous]) {
      const miss=await request(id);
      expect(miss.status).toBe(200);
      expect(await miss.json()).toEqual({receipt:null});
    }
    expect((await request('invalid')).status).toBe(400);
    expect((await request(receipt,manager.sessionCookie)).status).toBe(403);
    const check=(cookie?:string)=>handler.fetch(new Request(url+'?readiness=1',cookie ? {headers:{Cookie:cookie}} : {}),env);
    const readiness=await check(owner.sessionCookie);
    expect(readiness.status).toBe(200);
    expect(readiness.headers.get('Cache-Control')).toBe('no-store');
    const status=await readiness.json();
    expect(status).toMatchObject({intakeEnabled:false,receiverMode:'none',receiverConfigured:false,dispatchEnabled:false});
    expect(status).not.toHaveProperty('recentDeliveries');
    expect(status).not.toHaveProperty('eventRules');
    expect((await check(manager.sessionCookie)).status).toBe(403);
    expect((await check()).status).toBe(401);
    const plan=await db.prepare('EXPLAIN QUERY PLAN '+announcementReceiptLookupSql).bind(ALDER_ID,receipt).all<{detail:string}>();
    expect(plan.results.some(row=>/SEARCH announcement_deliveries USING INDEX announcement_deliveries_by_queued \(guild_id=\?\)/.test(row.detail))).toBe(true);
    expect(plan.results.some(row=>row.detail.includes('MATERIALIZE recent'))).toBe(true);
    expect(channelMessagePostCount).toBe(0);
  });

  beforeEach(async () => {
    nowMs = Date.now();
    discordGuildsStatus = 200;
    botGuildStatusOverride = null;
    botChannelsStatusOverride = null;
    botHasAdmin = true;
    botRolePosition = 2;
    botGuildFetchCount = 0;
    discordAuditLogStatusOverride = null;
    membersListStatusOverride = null;
    channelMessageStatusOverride = null;
    channelMessagePostCount = 0;
    deletedChannelMessages = [];
    channelMessageDeleteErrorCode = null;
    channelMessageEditCount = 0;
    lastChannelMessageEdit = null;
    webhookPostCount = 0;
    webhookEditCount = 0;
    webhookGuildOverride = null;
    lastPostedChannelMessageBody = null;
    lastPostedChannelAttachment = null;
    lastPostedWebhookBody = null;
    mockBotProfileByGuild = {};
    botInstalledGuildIds = new Set([ALDER_ID, BIRCH_ID]);
    userAGuilds = [
      {
        id: ALDER_ID,
        name: 'Alder Staging',
        icon: null,
        owner: true,
        permissions: String(1n << 5n),
      },
    ];
    userBGuilds = [
      {
        id: BIRCH_ID,
        name: 'Birch Staging',
        icon: null,
        owner: false,
        permissions: String(1n << 5n), // MANAGE_GUILD
      },
    ];

    await db.prepare('DELETE FROM social_alert_deliveries').run();
    await db.prepare('DELETE FROM social_provider_events').run();
    await db.prepare('DELETE FROM social_alert_rules').run();
    await db.prepare('DELETE FROM social_sources').run();
    await db.prepare('DELETE FROM scheduled_publications').run();
    await db.prepare('DELETE FROM embed_publications').run();
    await db.prepare('DELETE FROM announcement_rules').run();
    await db.prepare('DELETE FROM embed_template_revisions').run();
    await db.prepare('DELETE FROM embed_templates').run();
    await db.prepare('DELETE FROM sender_profiles').run();
    await db.prepare('DELETE FROM guild_webhooks').run();
    await db.prepare('DELETE FROM guild_media_assets').run();
    await db.prepare('DELETE FROM guild_bot_profiles').run();
    await db.prepare('DELETE FROM manager_notifications').run();
    await db.prepare('DELETE FROM notification_deliveries').run();
    await db.prepare('DELETE FROM notification_preferences').run();
    await db.prepare('DELETE FROM guild_issues').run();
    await db.prepare('DELETE FROM guild_appearance_settings').run();
    await db.prepare('DELETE FROM guild_audit_events').run();
    await db.prepare('DELETE FROM guild_settings').run();
    await db.prepare('DELETE FROM guilds').run();
    await db.prepare('DELETE FROM sessions').run();
    await db.prepare('DELETE FROM oauth_states').run();
  });

  it('rejects elapsed and ambiguous schedule timestamps before creating any schedule', async () => {
    const owner = await signInUser('code-user-a');
    const app = 'https://staging.example.workers.dev';
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const headers = { Cookie:owner.sessionCookie, Origin:app, 'X-CSRF-Token':owner.csrfToken, 'Content-Type':'application/json' };
    const create = (nextRunAt:string, enabled = true) => handler.fetch(new Request(app+'/api/guilds/'+ALDER_ID+'/embeds/schedule', {
      method:'POST',headers,body:JSON.stringify({ templateId:'missing-template',channelId:ALDER_ID.slice(0,15)+'901',nextRunAt }),
    }), {...env, STUDIO_SCHEDULE_DELIVERY_ENABLED: enabled ? 'true' : undefined});
    const inactive = await create('2099-11-01T01:30:00-05:00', false);
    expect(inactive.status).toBe(409);
    expect(await inactive.json()).toMatchObject({code:'STUDIO_SCHEDULE_DELIVERY_INACTIVE'});
    const resume = await handler.fetch(new Request(app+'/api/guilds/'+ALDER_ID+'/embeds/schedule/existing-id', {
      method:'PATCH',headers,body:JSON.stringify({status:'scheduled'}),
    }), env);
    expect(resume.status).toBe(409);
    expect(await resume.json()).toMatchObject({code:'STUDIO_SCHEDULE_DELIVERY_INACTIVE'});
    const past = await create('2001-02-03T06:00:00Z');
    expect(past.status).toBe(400);
    expect(await past.json()).toMatchObject({code:'SCHEDULE_TIME_NOT_FUTURE'});
    const noOffset = await create('2099-11-01T01:30');
    expect(noOffset.status).toBe(400);
    expect(await noOffset.json()).toMatchObject({code:'INVALID_SCHEDULE'});
    const future = await create('2099-11-01T01:30:00-05:00');
    expect(future.status).toBe(400);
    expect(await future.json()).toMatchObject({code:'REVISION_NOT_FOUND'});
    expect(await db.prepare('SELECT COUNT(*) AS count FROM scheduled_publications').first()).toEqual({count:0});
    expect(channelMessagePostCount).toBe(0);
  });

  it('saves event-specific plain messages and uploaded canvas art, previews them without a Discord send, and toggles the saved event',async()=>{
    const owner=await signInUser('code-user-a');
    const app='https://staging.example.workers.dev',path=app+'/api/guilds/'+ALDER_ID+'/announcements';
    const handler=createWorkerHandler({fetcher:mockFetcher,nowMs});
    const headers={Cookie:owner.sessionCookie,Origin:app,'X-CSRF-Token':owner.csrfToken,'Content-Type':'application/json'};
    const channel=ALDER_ID.slice(0,15)+'901';
    const generated=solidPng(320,180,[38,82,138]);
    const upload=await handler.fetch(new Request(path+'?background=Fixture+image',{method:'POST',
      headers:{...headers,'Content-Type':'image/png'},body:Uint8Array.from(generated)}),env);
    expect(upload.status).toBe(201);
    const {id}=await upload.json() as {id:string};
    const art={width:320,height:180,format:'png',layout:'text-only',background:'#111111',foreground:'#ffffff',accent:'#222222',
      backgroundImage:{assetId:id},canvasRadius:22};
    const send=async(method:string,body:unknown)=>handler.fetch(new Request(path,{method,headers,body:JSON.stringify(body)}),env);
    const saved=await send('POST',{kind:'boost',defaultEvent:true,name:'Boost',channelId:channel,inlineMessage:'Thanks {member.name}!',
      enabled:false,artwork:art});
    expect(saved.status).toBe(201);
    expect(await saved.json()).toEqual({id:'announcement-boost'});
    const preview=await send('POST',{preview:true,kind:'boost',name:'Boost',artwork:art});
    expect(preview.status).toBe(200);expect(preview.headers.get('content-type')).toBe('image/webp');
    const pixels=await decodeBannerWebp(new Uint8Array(await preview.arrayBuffer()));
    expect(pixels?.rgba[3]).toBe(0);
    expect([...pixels!.rgba.slice((20*320+20)*4,(20*320+20)*4+4)]).toEqual([38,82,138,255]);
    expect((await send('PATCH',{id:'announcement-boost',enabled:true,toggleOnly:true})).status).toBe(204);
    const workspace=await handler.fetch(new Request(path,{headers}),env);
    expect(workspace.status).toBe(200);
    expect(await workspace.json()).toMatchObject({rules:[],eventRules:[{id:'announcement-boost',enabled:1,inline_message:'Thanks {member.name}!'}]});
    expect((await send('PATCH',{id:'announcement-boost',enabled:false,toggleOnly:true})).status).toBe(204);
    expect(await db.prepare('SELECT enabled FROM announcement_rules WHERE guild_id=? AND id=?').bind(ALDER_ID,'announcement-boost').first()).toEqual({enabled:0});
    expect(channelMessagePostCount).toBe(0);
  });

  it('uses the signed-in current Discord profile instead of an old OAuth avatar in exact preview', async()=>{
    const owner=await signInUser('code-user-a');
    const app='https://staging.example.workers.dev',path=app+'/api/guilds/'+ALDER_ID+'/announcements';
    const user='500000000000000001',fresh='b'.repeat(32),stale='a'.repeat(32);
    await db.prepare('UPDATE sessions SET avatar_hash=? WHERE user_id=?').bind(stale,user).run();
    const generated=solidPng(320,320,[53,111,177]);
    const lookedUp:string[]=[];
    const fetcher:FetchLike=async (input,init)=>{
      const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
      if(url.pathname==='/api/v10/users/@me')return Response.json({id:user,username:'alice_alder',global_name:'Alice',discriminator:'0',avatar:fresh});
      if(url.hostname==='cdn.discordapp.com'){
        lookedUp.push(url.href);
        if(url.pathname==='/avatars/'+user+'/'+fresh+'.png')return new Response(Uint8Array.from(generated),{headers:{'Content-Type':'image/png'}});
        return new Response(null,{status:404});
      }
      return mockFetcher(input,init);
    };
    const handler=createWorkerHandler({fetcher,nowMs});
    const reply=await handler.fetch(new Request(path,{method:'POST',headers:{Cookie:owner.sessionCookie,Origin:app,
      'X-CSRF-Token':owner.csrfToken,'Content-Type':'application/json'},body:JSON.stringify({preview:true,kind:'join',artwork:{
        width:720,height:320,format:'png',layout:'left',background:'#101014',foreground:'#ffffff',accent:'#111111',edge:'none',avatar:{radius:100},
      }})}),env);
    expect(reply.status).toBe(200);
    const pixels=await decodeBannerWebp(new Uint8Array(await reply.arrayBuffer()));
    expect([...pixels!.rgba.slice((160*720+116)*4,(160*720+116)*4+4)]).toEqual([53,111,177,255]);
    expect(lookedUp).toEqual(['https://cdn.discordapp.com/avatars/'+user+'/'+fresh+'.png?size=256']);
    expect(channelMessagePostCount).toBe(0);
  });

  it('renders truthful initials on CDN outage and accepts a bounded avatar only for authenticated preview', async()=>{
    const owner=await signInUser('code-user-a');
    const app='https://staging.example.workers.dev',path=app+'/api/guilds/'+ALDER_ID+'/announcements';
    const user='500000000000000001';
    let avatarRequests=0;
    const fetcher:FetchLike=async (input,init)=>{
      const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
      if(url.pathname==='/api/v10/users/@me')return Response.json({id:user,username:'alice_alder',global_name:'Alice',avatar:'b'.repeat(32)});
      if(url.hostname==='cdn.discordapp.com'||url.hostname==='media.discordapp.net'){avatarRequests++;return new Response(null,{status:503});}
      return mockFetcher(input,init);
    };
    const handler=createWorkerHandler({fetcher,nowMs});
    const generated=solidPng(320,320,[35,104,175]);
    const previewAvatarPng=Buffer.from(generated).toString('base64');
    const body={preview:true,kind:'join',artwork:{width:720,height:320,format:'png',layout:'left',
      background:'#101014',foreground:'#ffffff',accent:'#111111',edge:'none',avatar:{radius:100}}};
    const send=async(payload:unknown,csrf=owner.csrfToken)=>handler.fetch(new Request(path,{method:'POST',headers:{Cookie:owner.sessionCookie,Origin:app,
      'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify(payload)}),env);
    const initials=await send(body);
    expect(initials.status).toBe(200);
    expect(initials.headers.get('X-Intendant-Preview-Avatar')).toBe('initials');
    expect(avatarRequests).toBeGreaterThan(0);
    avatarRequests=0;
    const picture=await send({...body,previewAvatarPng});
    expect(picture.status).toBe(200);
    expect(picture.headers.get('X-Intendant-Preview-Avatar')).toBe('browser');
    const rendered=await decodeBannerWebp(new Uint8Array(await picture.arrayBuffer()));
    expect([...rendered!.rgba.slice((160*720+116)*4,(160*720+116)*4+4)]).toEqual([35,104,175,255]);
    expect(avatarRequests).toBe(0);
    const previewAt=Date.UTC(2024,1,29,23,59);
    const datedArtwork={...body.artwork,layout:'text-only',title:'{event.date}',subtitle:''};
    const dated=await send({...body,previewAt,artwork:datedArtwork});
    expect(dated.status).toBe(200);
    const expected=await (await import('../worker/lib/announcement-artwork')).renderAnnouncementArtwork(datedArtwork,{title:'2024-02-29',kind:'join'});
    expect(new Uint8Array(await dated.arrayBuffer())).toEqual(expected.bytes);
    expect((await send({...body,previewAt:Number.MAX_SAFE_INTEGER})).status).toBe(400);
    expect((await send({...body,previewAvatarPng},'invalid')).status).toBe(403);
    expect((await send({...body,previewAvatarPng,preview:false})).status).toBe(400);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM guild_media_assets').first()).toEqual({count:0});
    expect(channelMessagePostCount).toBe(0);
  });

  it('saves and returns an independent inline Classic and V2 message without creating a manual template', async()=>{
    const owner=await signInUser('code-user-a');
    const base='https://staging.example.workers.dev',path=base+'/api/guilds/'+ALDER_ID+'/announcements';
    const handler=createWorkerHandler({fetcher:mockFetcher,nowMs});
    const headers={Cookie:owner.sessionCookie,Origin:base,'X-CSRF-Token':owner.csrfToken,'Content-Type':'application/json'};
    const channel=ALDER_ID.slice(0,15)+'901';
    const send=(method:string,body?:unknown,search='')=>handler.fetch(new Request(path+search,{method,headers,
      body:body===undefined?undefined:JSON.stringify(body)}),env);
    const resources=await send('GET',undefined,'?resources=1');
    expect(resources.status).toBe(200);
    expect(await resources.json()).toMatchObject({guild:{id:ALDER_ID},channelsStatus:'available',
      availableChannels:expect.arrayContaining([expect.objectContaining({id:channel,name:expect.any(String),privateForEveryone:expect.any(Boolean)})])});
    expect(await db.prepare('SELECT COUNT(*) AS total FROM embed_templates').first()).toEqual({total:0});
    const fields={content:'Welcome {member.mention}',embeds:[{id:'welcome',title:'Welcome to {server.name}',fields:[]}],
      linkButtons:[],attachments:[],componentsV2:[]};
    const setup={kind:'join',defaultEvent:true,name:'Welcome',channelId:channel,waitForScreening:false};
    const classic={mode:'classic',draft:fields};
    const saved=await send('POST',{...setup,enabled:true,message:classic});
    expect(saved.status).toBe(201);
    expect(await (await send('GET')).json()).toMatchObject({eventRules:[{id:'announcement-join',enabled:1,message:classic}]});
    const v2={mode:'components_v2',draft:{...fields,content:'',embeds:[],componentsV2:[
      {id:'nested',type:'container',blocks:[{id:'title',type:'text_display',content:'Welcome {member.mention}'}]},
    ]}};
    const pausedBanner={width:560,height:560,layout:'left',background:'#222222',foreground:'#ffffff',accent:'#637d99',canvasRadius:24};
    const updated=await send('PATCH',{...setup,id:'announcement-join',enabled:false,message:v2,disabledArtwork:pausedBanner});
    expect(updated.status).toBe(200);
    expect(await (await send('GET')).json()).toMatchObject({eventRules:[{id:'announcement-join',enabled:0,message:v2,artwork_json:null,disabled_artwork:pausedBanner}]});
    expect((await db.prepare('SELECT template_id,message_mode FROM embed_template_revisions ORDER BY version').all()).results)
      .toEqual([{template_id:'alert_tpl_announcement_'+ALDER_ID,message_mode:'classic'},
        {template_id:'alert_tpl_announcement_'+ALDER_ID,message_mode:'components_v2'}]);
    expect(await db.prepare("SELECT COUNT(*) AS total FROM embed_templates WHERE id NOT GLOB 'alert_tpl_*'").first()).toEqual({total:0});
    expect(channelMessagePostCount).toBe(0);
  });

  it('lets only a verified guild owner remember or forget an already-held neutral role without Discord writes', async () => {
    const owner = await signInUser('code-user-a');
    const manager = await signInUser('code-user-b');
    const memberId = '900009000000000001';
    const roleId = ALDER_ID.slice(0, 15) + '101';
    let writes = 0;
    const fetcher: FetchLike = async (input, options) => {
      const url = String(input);
      if (url.includes('discord.com/api/v10/guilds/') && options?.method && options.method !== 'GET') {
        writes++;
        return new Response(null, { status: 500 });
      }
      if (url.endsWith('/guilds/' + ALDER_ID + '/members/111111111111111111')) {
        return Response.json({ user: { id: '111111111111111111' }, roles: [ALDER_ID.slice(0, 15) + '102'] });
      }
      if (url.endsWith('/guilds/' + ALDER_ID + '/members/' + memberId)) return Response.json({
        user: { id: memberId }, roles: [roleId], pending: false, joined_at: new Date(nowMs - 20_000).toISOString(),
      });
      if (url.endsWith('/guilds/' + ALDER_ID + '/channels')) return Response.json([]);
      return mockFetcher(input, options);
    };
    const handler = createWorkerHandler({ fetcher, nowMs });
    const endpoint = (guildId: string) => 'https://staging.example.workers.dev/api/guilds/' + guildId + '/community/persistent-roles';
    const request = (method: string, token: string, cookie: string, body?: unknown, guildId = ALDER_ID) =>
      handler.fetch(new Request(endpoint(guildId), { method, headers: {
        Cookie: cookie, Origin: 'https://staging.example.workers.dev', 'X-CSRF-Token': token, 'Content-Type': 'application/json',
      }, ...(body ? { body: JSON.stringify(body) } : {}) }), env);
    expect((await request('GET', manager.csrfToken, manager.sessionCookie, undefined, BIRCH_ID)).status).toBe(403);
    expect((await request('PUT', 'bad', owner.sessionCookie, { memberId, roleId, days: 30 })).status).toBe(403);
    expect((await request('PUT', owner.csrfToken, owner.sessionCookie, { memberId, roleId, days: 100 })).status).toBe(400);
    expect((await request('PUT', owner.csrfToken, owner.sessionCookie,
      { memberId, roleId: ALDER_ID.slice(0, 15) + '103', days: 30 })).status).toBe(400);
    expect((await request('PUT', owner.csrfToken, owner.sessionCookie, { memberId, roleId, days: 30 })).status).toBe(204);
    expect(await (await request('GET', owner.csrfToken, owner.sessionCookie)).json()).toMatchObject({
      active: false, enrollments: [{ member_id: memberId, role_id: roleId, expires_at: nowMs + 30 * 86_400_000 }],
    });
    expect((await request('DELETE', owner.csrfToken, owner.sessionCookie, { memberId, roleId })).status).toBe(204);
    expect(await (await request('GET', owner.csrfToken, owner.sessionCookie)).json()).toMatchObject({ enrollments: [] });
    expect(writes).toBe(0);
  });

  it('prunes expired idle guild rows only on an explicitly enabled maintenance tick', async () => {
    const time = new Date(nowMs).toISOString();
    await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)')
      .bind(BIRCH_ID, 'Idle Birch', time, time).run();
    const expired = nowMs - communityInboxRetentionMs;
    for (const [key, received] of [['expired', expired], ['fresh', expired + 1]] as const) {
      await db.prepare(`INSERT INTO community_event_inbox
        (guild_id,event_key,kind,subject_id,observed_at,received_at)
        VALUES (?,?,'member_leave','900000000000000001',?,?)`).bind(BIRCH_ID, key, received, received).run();
    }
    const oldestBucket = Math.floor((nowMs - statsRetentionDays * statsDayMs) / statsHourMs) * statsHourMs;
    for (const bucket of [oldestBucket - statsHourMs, oldestBucket]) {
      await db.prepare('INSERT INTO community_stats_membership_hours (guild_id,bucket_start) VALUES (?,?)')
        .bind(BIRCH_ID, bucket).run();
      await db.prepare(`INSERT INTO community_stats_activity_hours
        (guild_id,kind,bucket_start,total,coverage_mask,covered_minutes,received_at)
        VALUES (?,'messages',?,1,1,1,?)`).bind(BIRCH_ID, bucket, bucket).run();
    }
    await db.prepare(`INSERT INTO community_stats_receipts (guild_id,event_digest,kind,observed_at)
      VALUES (?,?,'member_leave',?),(?,?,'member_leave',?)`)
      .bind(BIRCH_ID, 'old', expired - 1, BIRCH_ID, 'cutoff', expired).run();
    const jobs = () => db.prepare('SELECT event_key FROM community_event_inbox ORDER BY event_key').all();
    const scheduled = (cron: string) => ({ cron, type: 'scheduled', scheduledTime: nowMs });
    const failExternal = async () => { throw new Error('Unexpected network call'); };
    const handler = createWorkerHandler({ fetcher: failExternal, nowMs });
    await handler.scheduled(scheduled(communityMaintenanceCron), env);
    const activeEnv = { ...env, COMMUNITY_MAINTENANCE_ENABLED: 'true' };
    await handler.scheduled(scheduled(communityAnnouncementCron), activeEnv);
    expect((await jobs()).results).toEqual([{ event_key: 'expired' }, { event_key: 'fresh' }]);
    await handler.scheduled(scheduled(communityMaintenanceCron), activeEnv);
    expect((await jobs()).results).toEqual([{ event_key: 'fresh' }]);
    expect((await db.prepare('SELECT event_digest FROM community_stats_receipts').all()).results)
      .toEqual([{ event_digest: 'cutoff' }]);
    expect((await db.prepare('SELECT bucket_start FROM community_stats_membership_hours').all()).results)
      .toEqual([{ bucket_start: oldestBucket }]);
    expect((await db.prepare('SELECT bucket_start FROM community_stats_activity_hours').all()).results)
      .toEqual([{ bucket_start: oldestBucket }]);
  });

  it('reconnects through signed intake and stores one receipt per mocked Discord outcome', async () => {
    const root = 'synthetic-bridge-key-for-local-fixtures-only';
    const eventEnv = { ...env, COMMUNITY_INGEST_ROOT: root, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true' };
    const joinedAt = new Date(nowMs).toISOString();
    await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)')
      .bind(ALDER_ID, 'Alder', joinedAt, joinedAt).run();
    await db.prepare('INSERT INTO community_event_intake (guild_id,enabled) VALUES (?,1)').bind(ALDER_ID).run();
    await ensureStarterTemplatesForGuild(db, { guildId: ALDER_ID, guildName: 'Alder', iconHash: null, actorUserId: 'fixture' });
    const revision = (await db.prepare('SELECT id, template_id FROM embed_template_revisions WHERE guild_id = ? LIMIT 1')
      .bind(ALDER_ID).first<{ id: string; template_id: string }>())!;
    await db.prepare('UPDATE embed_template_revisions SET payload_json = ? WHERE id = ?')
      .bind(JSON.stringify({ content: 'Welcome {{member.name}}', embeds: [], linkButtons: [], attachments: [], componentsV2: [] }), revision.id).run();
    const channel = `${ALDER_ID.slice(0, 15)}901`;
    await db.prepare(`INSERT INTO announcement_rules
      (guild_id,id,name,kind,enabled,channel_id,template_id,revision_id,published_by,published_at,artwork_json)
      VALUES (?,'announcement-join','Welcome','join',1,?,?,?,?,?,?)`)
      .bind(ALDER_ID, channel, revision.template_id, revision.id, '500000000000000001', nowMs - 1,
        JSON.stringify({ width: 320, height: 180, layout: 'left', background: '#20232b', foreground: '#f6f7fb', accent: '#3f5678' })).run();

    let loseDiscordResponse = false;
    const handler = createWorkerHandler({ nowMs, fetcher: async (input, init) => {
      const response = await mockFetcher(input, init);
      if (init?.method !== 'POST' || !String(input).endsWith(`/channels/${channel}/messages`)) return response;
      const request = new Request(String(input), init);
      expect(request.headers.get('Content-Type')).toMatch(/^multipart\/form-data; boundary=/);
      const form = await request.formData();
      expect(JSON.parse(String(form.get('payload_json')))).toMatchObject({
        content: 'Welcome Aster everyone', attachments: [{ id: 0, filename: 'welcome-card.webp' }], allowed_mentions: { parse: [], roles: [] },
      });
      expect(form.get('files[0]')).toMatchObject({ name: 'welcome-card.webp', type: 'image/webp' });
      if (loseDiscordResponse) throw new Error('Discord response lost after acceptance');
      return response;
    } });
    let intakeRequests = 0;
    const deliver = createCommunityIntakeDelivery('https://staging.example.workers.dev/api/internal/community/events',
      new Map([[ALDER_ID, await deriveCommunityGuildKey(root, ALDER_ID)]]), async (input, init) => {
        const response = await handler.fetch(new Request(input, init), eventEnv);
        if (++intakeRequests === 1) throw new Error('intake response lost after acceptance');
        return response;
      }, () => nowMs);

    const controller = new AbortController();
    const connections: Array<{
      receive?: (frame: unknown) => void; closed?: (code: number) => void; send: ReturnType<typeof vi.fn<(frame: { op: number; d: unknown }) => void>>;
    }> = [];
    let checkpoint: GatewayCheckpoint | null = { sessionId: 'local-session', sequence: 1, resumeUrl: 'wss://gateway.discord.gg' };
    const run = runGatewayCompanion({
      url: 'wss://gateway.discord.gg', token: 'local-fixture-only', shard: [0, 1], intents: 3, random: () => 0, now: () => nowMs,
      connect: async () => {
        const connection: typeof connections[number] = { send: vi.fn() };
        connections.push(connection);
        return { send: connection.send, close: () => {}, listen(receive, closed) {
          Object.assign(connection, { receive, closed });
          return () => {};
        } };
      },
      acquireIdentify: async () => { throw new Error('Expected RESUME'); },
      loadCheckpoint: async () => checkpoint,
      saveCheckpoint: async (saved) => { checkpoint = saved; },
      deliver,
    }, controller.signal);
    const sendJoin = (sequence: number, userId: string) => ({
      op: 0, t: 'GUILD_MEMBER_ADD', s: sequence,
      d: { guild_id: ALDER_ID, user: { id: userId, username: 'Aster' }, nick: 'Aster @everyone', joined_at: joinedAt, pending: false },
    });
    const first = sendJoin(2, '900000000000000001');
    const second = sendJoin(4, '900000000000000002');
    const connect = async (index: number, sequence: number) => {
      await vi.waitFor(() => expect(connections[index]?.receive).toBeDefined(), { timeout: 4000 });
      const connection = connections[index];
      connection.receive!({ op: 10, d: { heartbeat_interval: 15_000 } });
      expect(connection.send).toHaveBeenCalledWith({ op: 6, d: expect.objectContaining({ seq: sequence }) });
      return connection;
    };
    const tick = () => handler.scheduled({ cron: communityAnnouncementCron }, eventEnv);
    const receipts = async () => (await db.prepare(`SELECT status,discord_message_id,error_code FROM announcement_deliveries
      WHERE guild_id = ? ORDER BY event_key`).bind(ALDER_ID).all()).results;
    try {
      (await connect(0, 1)).receive!(first);
      const resumed = await connect(1, 1);
      resumed.receive!(first);
      resumed.receive!({ op: 0, t: 'RESUMED', s: 3, d: {} });
      await vi.waitFor(() => expect(checkpoint?.sequence).toBe(3), { timeout: 4000 });
      await Promise.all([tick(), tick()]);
      expect(channelMessagePostCount).toBe(1);
      expect(intakeRequests).toBe(2);
      expect(await db.prepare('SELECT COUNT(*) AS count FROM community_event_inbox').first('count')).toBe(1);
      expect(await receipts()).toEqual([{ status: 'sent', discord_message_id: '990000000000000001', error_code: null }]);

      loseDiscordResponse = true;
      resumed.receive!(second);
      await vi.waitFor(() => expect(checkpoint?.sequence).toBe(4), { timeout: 4000 });
      await tick();
      resumed.closed!(1006);
      const recovered = await connect(2, 4);
      recovered.receive!(second);
      recovered.receive!({ op: 0, t: 'RESUMED', s: 5, d: {} });
      await vi.waitFor(() => expect(checkpoint?.sequence).toBe(5), { timeout: 4000 });
      await Promise.all([tick(), tick()]);
      expect(channelMessagePostCount).toBe(2);
      expect(await receipts()).toEqual([
        { status: 'sent', discord_message_id: '990000000000000001', error_code: null },
        { status: 'ambiguous', discord_message_id: null, error_code: 'NETWORK_TIMEOUT' },
      ]);
    } finally {
      controller.abort();
      await run;
    }
  });

  it('reports announcement receiver mode and dispatcher scope without claiming external receiver health', async () => {
    const owner = await signInUser('code-user-a');
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const url = 'https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/announcements';
    const headers = { Cookie: owner.sessionCookie };
    const workspace = async (config: Env) => {
      const result = await handler.fetch(new Request(url, { headers }), config);
      expect(result.status).toBe(200);
      return await result.json();
    };
    const health = vi.fn(async () => ({ ready: true, reason: 'connected' }));
    const getByName = vi.fn(() => ({ health }));
    const receiver = { getByName } as unknown as Env['ANNOUNCEMENT_GATEWAY'];

    expect(await workspace(env)).toMatchObject({
      receiverMode: 'none', receiverConfigured: false, intakeEnabled: false,
      dispatchEnabled: false, dispatchBlockReason: 'disabled',
    });
    const externallyConfigured = { ...env, COMMUNITY_INGEST_ROOT: 'synthetic-community-ingest-test-configuration' };
    expect(await workspace(externallyConfigured)).toMatchObject({
      receiverMode: 'external', receiverConfigured: true, intakeEnabled: false,
      dispatchEnabled: false, dispatchBlockReason: 'disabled',
    });

    const outside = await workspace({ ...externallyConfigured, ANNOUNCEMENT_GATEWAY: receiver,
      COMMUNITY_GATEWAY_GUILD_ID: BIRCH_ID, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true' });
    expect(outside).toMatchObject({
      receiverMode: 'external', receiverConfigured: true, dispatchEnabled: false, dispatchBlockReason: 'outside_managed_guild',
    });
    expect(outside).not.toHaveProperty('gatewayStatus');
    expect(getByName).not.toHaveBeenCalled();

    expect(await workspace({ ...externallyConfigured, ANNOUNCEMENT_GATEWAY: receiver,
      COMMUNITY_GATEWAY_GUILD_ID: ALDER_ID, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true' })).toMatchObject({
      receiverMode: 'external', receiverConfigured: true, intakeEnabled: false,
      dispatchEnabled: true, dispatchBlockReason: null,
    });
    expect(getByName).not.toHaveBeenCalled();
    expect(health).not.toHaveBeenCalled();
    const issueCheck = await handler.fetch(new Request(
      'https://staging.example.workers.dev/api/guilds/'+ALDER_ID+'/announcements?readiness=1',
      { headers:{Cookie:owner.sessionCookie} },
    ), { ...externallyConfigured, ANNOUNCEMENT_GATEWAY: receiver,
      COMMUNITY_GATEWAY_GUILD_ID: ALDER_ID, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true' });
    expect(issueCheck.status).toBe(200);
    expect(await issueCheck.json()).toMatchObject({receiverMode:'external',dispatchEnabled:true});
    expect(getByName).not.toHaveBeenCalled();
    expect(health).not.toHaveBeenCalled();
    expect(channelMessagePostCount).toBe(0);
  });

  it('reports malformed Discord success as uncertain without retrying the multipart send', async () => {
    const fetcher = vi.fn(async () => new Response('<incomplete response>', { status: 200 }));
    const result = await createDiscordBotMessage(env, {
      targetChannelOrThreadId: '900000000000000010', allowedRoleIds: [], payload: { content: 'Fixture' },
      attachments: [{ filename: 'fixture.png', contentType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) }],
    }, fetcher);
    expect(result).toMatchObject({ ok: false, kind: 'ambiguous', errorCode: 'MISSING_MESSAGE_ID' });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it.each(['classic', 'components_v2'] as const)('sends one %s card across Gateway replay and rejects another guild scope', async (mode) => {
    const root = 'synthetic-community-ingest-key-for-tests';
    const scopedEnv = { ...env, COMMUNITY_INGEST_ROOT: root };
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const joinedAt = new Date(nowMs).toISOString();
    await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)')
      .bind(ALDER_ID, 'Alder', joinedAt, joinedAt).run();
    const frame = { op: 0, t: 'GUILD_MEMBER_ADD', s: 8, d: {
      guild_id: ALDER_ID, user: { id: '900000000000000001' }, pending: true, joined_at: joinedAt,
    } };
    const encoder = new TextEncoder();
    async function signedRequest(session: string, guild: string, timestamp = nowMs, packet = frame, observedAt = nowMs) {
      const body = JSON.stringify(normalizeCommunityDispatch(packet, session, observedAt));
      const hmac = async (key: BufferSource, value: string) => crypto.subtle.sign('HMAC',
        await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
        encoder.encode(value),
      );
      const scoped = await hmac(encoder.encode(root), `community-guild-v1:${guild}`);
      const mac = await hmac(scoped, `intendant-community-v1\n${guild}\n${timestamp}\n${body}`);
      return new Request('https://staging.example.workers.dev/api/internal/community/events', {
        method: 'POST', body, headers: {
          'X-Intendant-Guild': guild,
          'X-Intendant-Timestamp': String(timestamp),
          'X-Intendant-Signature': Buffer.from(mac).toString('hex'),
        },
      });
    }
    expect((await handler.fetch(await signedRequest('initial', ALDER_ID), env)).status).toBe(404);
    expect((await handler.fetch(await signedRequest('initial', ALDER_ID), scopedEnv)).status).toBe(204);
    expect((await db.prepare('SELECT guild_id FROM community_event_inbox').all()).results).toEqual([]);
    await db.prepare('INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)').bind(ALDER_ID).run();
    expect((await handler.fetch(await signedRequest('initial', ALDER_ID), scopedEnv)).status).toBe(204);
    expect((await handler.fetch(await signedRequest('new_session', ALDER_ID), scopedEnv)).status).toBe(204);
    expect((await handler.fetch(await signedRequest('initial', BIRCH_ID), scopedEnv)).status).toBe(400);
    expect((await handler.fetch(await signedRequest('initial', ALDER_ID, nowMs - 301_000), scopedEnv)).status).toBe(401);
    const inbox = await db.prepare('SELECT guild_id, kind FROM community_event_inbox').all();
    expect(inbox.results).toEqual([{ guild_id: ALDER_ID, kind: 'member_join' }]);

    await ensureStarterTemplatesForGuild(db, { guildId: ALDER_ID, guildName: 'Alder', iconHash: null, actorUserId: 'fixture' });
    const revision = await db.prepare('SELECT id, template_id FROM embed_template_revisions WHERE guild_id = ? LIMIT 1')
      .bind(ALDER_ID).first<{ id: string; template_id: string }>();
    expect(revision).toBeTruthy();
    const channel = `${ALDER_ID.slice(0, 15)}901`;
    await db.prepare(`UPDATE embed_template_revisions SET message_mode = ?, payload_json = ? WHERE id = ?`).bind(mode, JSON.stringify({
      content: mode === 'classic' ? 'Welcome to {{server.name}}' : '', embeds: [], linkButtons: [], attachments: [],
      componentsV2: mode === 'components_v2' ? [{ id: 'greeting', type: 'text_display', content: 'Welcome to {{server.name}}' }] : [],
    }), revision!.id).run();
    const subject = frame.d.user.id;
    const owner=await signInUser('code-user-a');
    const base='https://staging.example.workers.dev';
    const announcementsUrl=`${base}/api/guilds/${ALDER_ID}/announcements`;
    const ownerHeaders={Cookie:owner.sessionCookie,Origin:base,'X-CSRF-Token':owner.csrfToken,'Content-Type':'application/json'};
    const payload={
      content:mode==='classic'?'Welcome to {server.name}, {member.mention}!':'',embeds:[],linkButtons:[],attachments:[],
      componentsV2:mode==='components_v2'?[
        {id:'greeting',type:'text_display',content:'Welcome to {server.name}, {member.mention}!'},
        {id:'container',type:'container',blocks:[{id:'gallery',type:'media_gallery',items:[{id:'art',url:'{announcement.image}'}]}]},
      ]:[],
    };
    const inlineSaved=await handler.fetch(new Request(announcementsUrl,{method:'POST',headers:ownerHeaders,body:JSON.stringify({
      defaultEvent:true,kind:'join',name:'Welcome',channelId:channel,enabled:true,waitForScreening:true,
      message:{mode,draft:payload},artwork:{width:320,height:180,layout:'left',background:'#20232b',foreground:'#f6f7fb',accent:'#3f5678'},
    })}),scopedEnv);
    expect(inlineSaved.status).toBe(201);
    await db.prepare("UPDATE announcement_rules SET published_at=? WHERE guild_id=? AND id='announcement-join'")
      .bind(nowMs-1,ALDER_ID).run();
    const canonical = await db.prepare("SELECT revision_id FROM announcement_rules WHERE guild_id=? AND id='announcement-join'")
      .bind(ALDER_ID).first<{revision_id:string}>();
    expect(canonical?.revision_id).toBeTruthy();
    for (const [id, enabled, publishedAt] of [['legacy-enabled', 1, nowMs - 1], ['off', 0, nowMs - 1], ['later', 1, nowMs + 1]]) {
      await db.prepare(`INSERT INTO announcement_rules
        (guild_id,id,name,kind,enabled,channel_id,template_id,revision_id,published_by,published_at)
        VALUES (?, ?, ?, 'join', ?, ?, ?, ?, ?, ?)`).bind(
        ALDER_ID, id, id, enabled, channel, revision!.template_id, revision!.id, '500000000000000001', publishedAt,
      ).run();
    }
    expect(await enqueueSubjectAnnouncements(db, ALDER_ID, subject, nowMs)).toEqual({ queued: 0, truncated: false });
    const screening = { ...frame, t: 'GUILD_MEMBER_UPDATE', s: 9, d: { ...frame.d, pending: false } };
    expect((await handler.fetch(await signedRequest('initial', ALDER_ID, nowMs, screening, nowMs + 1), scopedEnv)).status).toBe(204);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM announcement_work').first()).toEqual({ count: 1 });
    const planned = await Promise.all([
      enqueueSubjectAnnouncements(db, ALDER_ID, subject, nowMs + 1),
      enqueueSubjectAnnouncements(db, ALDER_ID, subject, nowMs + 1),
    ]);
    expect(planned.reduce((total, result) => total + result.queued, 0)).toBe(1);
    expect((await db.prepare('SELECT rule_id, channel_id, revision_id, status FROM announcement_deliveries').all()).results)
      .toEqual([{ rule_id: 'announcement-join', channel_id: channel, revision_id: canonical!.revision_id, status: 'pending' }]);
    await db.prepare('UPDATE announcement_rules SET artwork_json = NULL WHERE guild_id = ? AND id = ?')
      .bind(ALDER_ID, 'announcement-join').run();
    await runAnnouncementTick(scopedEnv, mockFetcher, nowMs + 1);
    expect(channelMessagePostCount).toBe(0);
    const activeEnv = { ...scopedEnv, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true' };
    await Promise.all([runAnnouncementTick(activeEnv, mockFetcher, nowMs + 1),
      runAnnouncementTick(activeEnv, mockFetcher, nowMs + 1)]);
    expect(channelMessagePostCount).toBe(1);
    expect(lastPostedChannelMessageBody).toMatchObject({ allowed_mentions: { parse: [] } });
    expect(lastPostedChannelMessageBody).toMatchObject({ allowed_mentions: { parse: [], roles: [] },
      attachments: [{ id: 0, filename: 'welcome-card.webp' }] });
    if (mode === 'components_v2') expect(lastPostedChannelMessageBody).toMatchObject({ flags: 32768, components: [
      { type: 10, content: expect.stringContaining('Welcome to ') },
      { type: 17, components: [{type: 12, items: [{media: {url: 'attachment://welcome-card.webp'}}]}] },
    ] });
    expect(lastPostedChannelAttachment).toMatchObject({ name: 'welcome-card.webp', type: 'image/webp' });
    const card = Buffer.from(await lastPostedChannelAttachment!.arrayBuffer());
    expect(card.toString('ascii', 0, 4)).toBe('RIFF');
    expect(card.toString('ascii', 8, 16)).toBe('WEBPVP8L');
    expect(await db.prepare('SELECT COUNT(*) AS count FROM guild_media_assets').first()).toEqual({ count: 0 });
    expect(await db.prepare('SELECT status FROM announcement_deliveries').first()).toEqual({ status: 'sent' });
    await db.prepare("UPDATE announcement_deliveries SET status = 'sending' WHERE rule_id = 'announcement-join'").run();
    const confirmed=await db.prepare('SELECT attempted_at FROM announcement_deliveries').first<{ attempted_at:number }>();
    const attemptedAt=confirmed!.attempted_at;
    // Artwork is prepared before the transport claim, so its timestamp may follow the wake.
    expect(attemptedAt).toBeGreaterThanOrEqual(nowMs+1);
    await runAnnouncementTick(activeEnv, mockFetcher, attemptedAt + 60_000);
    expect(channelMessagePostCount).toBe(1);
    expect(await db.prepare('SELECT status, error_code FROM announcement_deliveries').first())
      .toEqual({ status: 'ambiguous', error_code: 'SEND_INTERRUPTED' });
    expect(await enqueueSubjectAnnouncements(db, ALDER_ID, subject, nowMs + 61_001))
      .toEqual({ queued: 0, truncated: false });
    await runAnnouncementTick(activeEnv, mockFetcher, nowMs + 62_000);
    expect(channelMessagePostCount).toBe(1);
    const history = await handler.fetch(new Request(announcementsUrl, { headers: ownerHeaders }), activeEnv);
    expect(history.status).toBe(200);
    expect(await history.json()).toMatchObject({ recentDeliveries: [{
      status: 'ambiguous', attempt_count: 1, attempted_at: attemptedAt, next_attempt_at: 0, error_code: 'SEND_INTERRUPTED',
    }] });
    const preview = await handler.fetch(new Request(announcementsUrl, { method: 'POST', headers: ownerHeaders,
      body: JSON.stringify({ preview: true, name: 'Welcome', artwork: { width: 320, height: 180, layout: 'left',
        background: '#20232b', foreground: '#f6f7fb', accent: '#3f5678' } }),
    }), activeEnv);
    expect(preview.status).toBe(200);
    expect(preview.headers.get('Content-Type')).toBe('image/webp');
    expect(preview.headers.get('Cache-Control')).toBe('no-store');
    expect(Buffer.from(await preview.arrayBuffer()).toString('ascii', 8, 16)).toBe('WEBPVP8L');
    expect(channelMessagePostCount).toBe(1);
    const published = await handler.fetch(new Request(announcementsUrl, { method: 'POST', headers: ownerHeaders,
      body: JSON.stringify({ kind: 'join', name: 'Welcome', channelId: channel, templateId: revision!.template_id,
        revisionId: revision!.id, artwork: { width: 320, height: 180, layout: 'left', background: '#20232b',
          foreground: '#f6f7fb', accent: '#3f5678' } }),
    }), activeEnv);
    expect(published.status).toBe(201);
    const created = await published.json() as { id: string };
    expect(await db.prepare('SELECT enabled FROM announcement_rules WHERE id = ?').bind(created.id).first()).toEqual({ enabled: 0 });
    expect(await db.prepare('SELECT artwork_json FROM announcement_rules WHERE id = ?').bind(created.id).first())
      .toMatchObject({ artwork_json: expect.stringContaining('"width":320') });
    expect((await handler.fetch(new Request(announcementsUrl, { method: 'PATCH', headers: { Cookie: owner.sessionCookie },
      body: JSON.stringify({ id: created.id, enabled: false }),
    }), activeEnv)).status).toBe(403);
    await db.prepare(`INSERT INTO announcement_deliveries
      (guild_id,rule_id,event_key,subject_id,channel_id,template_id,revision_id,queued_at)
      VALUES (?,?,'obsolete',?,?,?,?,?)`).bind(ALDER_ID, created.id, subject, channel,
        revision!.template_id, revision!.id, nowMs).run();
    const updatedRule = await handler.fetch(new Request(announcementsUrl, { method: 'PATCH', headers: ownerHeaders,
      body: JSON.stringify({ id: created.id, kind: 'join', name: 'Welcome back', channelId: channel,
        templateId: revision!.template_id, revisionId: revision!.id, enabled: true, artwork: {
          format: 'png', width: 320, height: 180, layout: 'right', background: '#20232b', foreground: '#f6f7fb', accent: '#3f5678' } }),
    }), activeEnv);
    expect(updatedRule.status).toBe(200);
    expect(await updatedRule.json()).toEqual({ id: created.id });
    expect(await db.prepare('SELECT enabled, name, artwork_json FROM announcement_rules WHERE id = ?').bind(created.id).first())
      .toMatchObject({ enabled: 1, name: 'Welcome back', artwork_json: expect.stringContaining('"format":"webp"') });
    expect(await db.prepare('SELECT status, error_code FROM announcement_deliveries WHERE rule_id = ?').bind(created.id).first())
      .toMatchObject({ status: 'cancelled', error_code: 'RULE_UPDATED' });
    expect(channelMessagePostCount).toBe(1);
  });

  it('dispatches one fresh join, leave, boost, and ban through announcement intake without backfill or overlap', async () => {
    const root = 'fixture-announcement-intake-root-only';
    const active = { ...env, COMMUNITY_INGEST_ROOT: root, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true', COMMUNITY_GATEWAY_GUILD_ID: ALDER_ID };
    const checked = nowMs + 60_000;
    const joinedAt = new Date(nowMs).toISOString();
    const channel = `${ALDER_ID.slice(0, 15)}901`;
    await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)')
      .bind(ALDER_ID, 'Alder', joinedAt, joinedAt).run();
    await db.prepare('INSERT INTO community_event_intake (guild_id,enabled) VALUES (?,1)').bind(ALDER_ID).run();
    await ensureStarterTemplatesForGuild(db, { guildId: ALDER_ID, guildName: 'Alder', iconHash: null, actorUserId: 'fixture' });
    const revision = (await db.prepare('SELECT id, template_id FROM embed_template_revisions WHERE guild_id = ? LIMIT 1')
      .bind(ALDER_ID).first<{ id: string; template_id: string }>())!;
    await db.prepare('UPDATE embed_template_revisions SET message_mode = ?, payload_json = ? WHERE id = ?')
      .bind('classic', JSON.stringify({ content: '{event.type} fixture', embeds: [], linkButtons: [], attachments: [], componentsV2: [] }),
        revision.id).run();

    for (const kind of ['join', 'leave', 'boost', 'ban']) {
      await db.prepare(`INSERT INTO announcement_rules
        (guild_id,id,name,kind,enabled,wait_for_screening,channel_id,template_id,revision_id,published_by,published_at)
        VALUES (?,?,?,?,1,1,?,?,?,?,?)`)
        .bind(ALDER_ID, 'announcement-' + kind, kind, kind, channel, revision.template_id, revision.id,
          '500000000000000001', nowMs - 1).run();
    }

    const fetcher: FetchLike = async (input, init) => {
      const response = await mockFetcher(input, init);
      if (!String(input).endsWith(`/guilds/${ALDER_ID}/channels`) || !response.ok) return response;
      const channels = await response.json() as Array<{ id: string }>;
      return Response.json(channels.map((entry) => entry.id === channel
        ? { ...entry, permission_overwrites: [{ id: ALDER_ID, type: 0, allow: '0', deny: '1024' }] }
        : entry));
    };
    const handler = createWorkerHandler({ fetcher, nowMs: checked });
    const key = await deriveCommunityGuildKey(root, ALDER_ID);
    async function intake(type: string, sequence: number, subject: number,
      fields: Record<string, unknown> = {}, replayed = false) {
      const event = normalizeCommunityDispatch({ op: 0, t: type, s: sequence, d: {
        guild_id: ALDER_ID, user: { id: String(900000000000000000n + BigInt(subject)) }, ...fields,
      } }, 'integration-session', nowMs + sequence)!;
      if (sequence <= 4) {
        await persistCommunityMemberEvent(active, { ...event, guildId: '900000000000000009' }, checked, true);
        await persistCommunityMemberEvent(active, event, checked, true);
        return;
      }
      const signed = await signCommunityEvent(replayed ? { ...event, replayed: true } : event, key, checked);
      const response = await handler.fetch(new Request('https://staging.example.workers.dev/api/internal/community/events', {
        ...signed, method: 'POST',
      }), active);
      expect(response.status).toBe(204);
    }

    await intake('GUILD_MEMBER_ADD', 1, 1, { joined_at: joinedAt, pending: false });
    await intake('GUILD_MEMBER_REMOVE', 2, 2);
    await intake('GUILD_MEMBER_UPDATE', 3, 3, { joined_at: joinedAt, premium_since: joinedAt });
    await intake('GUILD_MEMBER_UPDATE', 4, 3, { joined_at: joinedAt, premium_since: joinedAt });
    await intake('GUILD_MEMBER_REMOVE', 5, 4);
    await intake('GUILD_BAN_ADD', 6, 4);
    await intake('GUILD_BAN_ADD', 7, 5, {}, true);
    await intake('GUILD_MEMBER_REMOVE', 8, 6, {}, true);
    await intake('GUILD_MEMBER_ADD', 9, 7, { joined_at: new Date(nowMs - 360_000).toISOString(), pending: false }, true);
    await intake('GUILD_MEMBER_ADD', 1, 1, { joined_at: joinedAt, pending: false });
    await db.prepare(`INSERT INTO announcement_deliveries
      (guild_id,rule_id,event_key,subject_id,channel_id,template_id,revision_id,queued_at)
      VALUES (?,'announcement-join','old','900000000000000008',?,?,?,?)`)
      .bind(ALDER_ID, channel, revision.template_id, revision.id, nowMs - 360_000).run();

    await handler.scheduled({ cron: communityAnnouncementCron }, active);
    const rows = (await db.prepare(`SELECT rule_id, status, error_code, discord_message_id
      FROM announcement_deliveries ORDER BY rule_id, status`).all()).results;
    expect(channelMessagePostCount).toBe(4);
    expect(rows.filter((row) => row.status === 'sent').map((row) => row.rule_id))
      .toEqual(['announcement-ban', 'announcement-boost', 'announcement-join', 'announcement-leave']);
    expect(rows.every((row) => row.status === 'sent' ? typeof row.discord_message_id === 'string' :
      row.status === 'cancelled' && row.error_code === 'EVENT_EXPIRED')).toBe(true);
    expect(lastPostedChannelMessageBody).toMatchObject({ allowed_mentions: { parse: [], roles: [] } });
  });

  it('saves an enabled announcement without activating event intake or waking a receiver', async () => {
    const owner = await signInUser('code-user-a');
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const wakeForEnabledRule = vi.fn(async () => {});
    const health = vi.fn(async () => ({ ready: false, reason: 'no_enabled_rules' }));
    const receiver = { getByName: vi.fn(() => ({ health, wakeForEnabledRule })) } as unknown as Env['ANNOUNCEMENT_GATEWAY'];
    const base = 'https://staging.example.workers.dev';
    const ownerHeaders = {
      Cookie: owner.sessionCookie, Origin: base, 'X-CSRF-Token': owner.csrfToken, 'Content-Type': 'application/json',
    };
    const channel = `${ALDER_ID.slice(0, 15)}901`;
    const scopedEnv: Env = {
      ...env,
      ANNOUNCEMENT_GATEWAY: receiver,
      COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true',
      COMMUNITY_GATEWAY_GUILD_IDS: `${ALDER_ID},${BIRCH_ID}`,
    };

    const created = await handler.fetch(new Request(`${base}/api/guilds/${ALDER_ID}/announcements`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        defaultEvent: true, kind: 'join', name: 'Welcome', channelId: channel, enabled: false, waitForScreening: true,
        message: { mode: 'plain', draft: { content: 'Welcome {member.name}', embeds: [], linkButtons: [], attachments: [], componentsV2: [] } },
      }),
    }), scopedEnv);
    expect(created.status).toBe(201);
    expect(await db.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?').bind(ALDER_ID).first()).toBeNull();
    expect(wakeForEnabledRule).not.toHaveBeenCalled();

    const toggled = await handler.fetch(new Request(`${base}/api/guilds/${ALDER_ID}/announcements`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ id: 'announcement-join', enabled: true, toggleOnly: true }),
    }), scopedEnv);
    expect(toggled.status).toBe(204);
    expect(await db.prepare('SELECT enabled FROM announcement_rules WHERE guild_id = ? AND id = ?')
      .bind(ALDER_ID, 'announcement-join').first()).toEqual({ enabled: 1 });
    expect(await db.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?').bind(ALDER_ID).first()).toBeNull();
    expect(wakeForEnabledRule).not.toHaveBeenCalled();
    expect(await db.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?').bind(BIRCH_ID).first()).toBeNull();
  });

  it('activates external intake on announcement save and promptly delivers Welcome, Boost, and Ban via waitUntil without cron or DOs', async () => {
    const owner = await signInUser('code-user-a');
    const root = 'fixture-external-waituntil-root-secret';
    const base = 'https://staging.example.workers.dev';
    const ownerHeaders = {
      Cookie: owner.sessionCookie, Origin: base, 'X-CSRF-Token': owner.csrfToken, 'Content-Type': 'application/json',
    };
    const channel = `${ALDER_ID.slice(0, 15)}901`;
    const wakeForEnabledRule = vi.fn(async () => {});
    const receiver = { getByName: vi.fn(() => ({ wakeForEnabledRule })) } as unknown as Env['ANNOUNCEMENT_GATEWAY'];
    const fetcher: FetchLike = async (input, init) => {
      const response = await mockFetcher(input, init);
      if (!String(input).endsWith(`/guilds/${ALDER_ID}/channels`) || !response.ok) return response;
      const channels = await response.json() as Array<{ id: string }>;
      return Response.json(channels.map((entry) => entry.id === channel
        ? { ...entry, permission_overwrites: [{ id: ALDER_ID, type: 0, allow: '0', deny: '1024' }] }
        : entry));
    };
    const handler = createWorkerHandler({ fetcher, nowMs });
    const activeEnv: Env = {
      ...env,
      ANNOUNCEMENT_GATEWAY: receiver,
      COMMUNITY_INGEST_ROOT: root,
      COMMUNITY_ANNOUNCEMENTS_ENABLED: 'true',
      COMMUNITY_GATEWAY_GUILD_ID: ALDER_ID,
    };

    for (const [kind, label] of [['join', 'Welcome'], ['leave', 'Goodbye'], ['boost', 'Boost'], ['ban', 'Ban']] as const) {
      const saved = await handler.fetch(new Request(`${base}/api/guilds/${ALDER_ID}/announcements`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          defaultEvent: true,
          kind,
          name: label,
          channelId: channel,
          enabled: true,
          waitForScreening: true,
          message: { mode: 'plain', draft: { content: `${label} {member.name}`, embeds: [], linkButtons: [], attachments: [], componentsV2: [] } },
        }),
      }), activeEnv);
      expect(saved.status).toBe(201);
    }

    // Intake was enabled automatically, and the DO stub was never called.
    expect(await db.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?').bind(ALDER_ID).first())
      .toEqual({ enabled: 1 });
    expect(wakeForEnabledRule).not.toHaveBeenCalled();

    const eventNow = Date.now() + 1000;
    const waitTasks: Promise<unknown>[] = [];
    const ctx = {
      waitUntil(promise: Promise<unknown>) {
        waitTasks.push(promise);
      },
    };
    const key = await deriveCommunityGuildKey(root, ALDER_ID);
    const joinedAt = new Date(eventNow).toISOString();
    const ingestHandler = createWorkerHandler({ fetcher, nowMs: eventNow });

    async function sendSigned(type: string, sequence: number, subject: number, fields: Record<string, unknown> = {}) {
      const event = normalizeCommunityDispatch({
        op: 0, t: type, s: sequence,
        d: { guild_id: ALDER_ID, user: { id: String(910000000000000000n + BigInt(subject)), username: 'Member' + subject }, ...fields },
      }, 'external-host-session', eventNow)!;
      const signed = await signCommunityEvent(event, key, eventNow);
      const response = await ingestHandler.fetch(new Request(`${base}/api/internal/community/events`, {
        ...signed, method: 'POST',
      }), activeEnv, ctx);
      expect(response.status).toBe(204);
    }

    // Immediate events (Welcome, Boost, Ban) dispatch via waitUntil without cron.
    await sendSigned('GUILD_MEMBER_ADD', 1, 1, { joined_at: joinedAt, pending: false });
    await sendSigned('GUILD_MEMBER_UPDATE', 2, 2, { joined_at: joinedAt, premium_since: joinedAt });
    await sendSigned('GUILD_BAN_ADD', 3, 3);
    // Ordinary leave stays held for 30s and does NOT wake premature dispatch.
    await sendSigned('GUILD_MEMBER_REMOVE', 4, 4);
    expect(waitTasks).toHaveLength(3);
    await Promise.all(waitTasks);
    expect(channelMessagePostCount).toBe(3);

    // Recovery cron flushes the held leave once the 30s window elapses, and scheduledTasksCron runs non-announcement jobs cleanly.
    const laterHandler = createWorkerHandler({ fetcher, nowMs: eventNow + 31_000 });
    await laterHandler.scheduled({ cron: communityAnnouncementCron }, activeEnv);
    expect(channelMessagePostCount).toBe(4);
    await laterHandler.scheduled({ cron: scheduledTasksCron }, { ...activeEnv, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'false' });
    const rows = (await db.prepare('SELECT rule_id, status, discord_message_id FROM announcement_deliveries WHERE guild_id = ? ORDER BY rule_id')
      .bind(ALDER_ID).all()).results;
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.status === 'sent' && typeof r.discord_message_id === 'string')).toBe(true);
  });

  it('rejects OAuth state replay, missing nonce binding, CSRF tampering, and revoked sessions', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const sessionA = await signInUser('code-user-a');

    // Replay same OAuth state must fail
    const replayResp = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/auth/callback?code=code-user-a&state=${encodeURIComponent(sessionA.state)}`,
        {
          headers: {
            Cookie: `intendant_oauth_nonce=${encodeURIComponent(sessionA.oauthNonce)}`,
          },
        },
      ),
      env,
    );
    expect(replayResp.status).toBe(400);

    // Logout without CSRF token fails
    const badCsrfLogout = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/auth/logout', {
        method: 'POST',
        headers: {
          Cookie: sessionA.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
        },
      }),
      env,
    );
    expect(badCsrfLogout.status).toBe(403);

    // Logout from mismatched Origin fails
    const badOriginLogout = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/auth/logout', {
        method: 'POST',
        headers: {
          Cookie: sessionA.sessionCookie,
          Origin: 'https://evil.example',
          'X-CSRF-Token': sessionA.csrfToken,
        },
      }),
      env,
    );
    expect(badOriginLogout.status).toBe(403);

    // Valid logout revokes session
    const validLogout = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/auth/logout', {
        method: 'POST',
        headers: {
          Cookie: sessionA.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': sessionA.csrfToken,
        },
      }),
      env,
    );
    expect(validLogout.status).toBe(200);

    const postLogoutCheck = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/guilds', {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(postLogoutCheck.status).toBe(401);
  });

  it('enforces two-guild tenant isolation, uniform 403 on forged IDs, and revoked authority denial', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const sessionA = await signInUser('code-user-a');
    const sessionB = await signInUser('code-user-b');

    // User B populates Birch in D1
    const birchDetailResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}`, {
        headers: { Cookie: sessionB.sessionCookie },
      }),
      env,
    );
    expect(birchDetailResp.status).toBe(200);

    // User A tries to read Birch (exists in D1) and a forged guild ID (does not exist): uniform 403
    const crossRead = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    const forgedRead = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${FORGED_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(crossRead.status).toBe(403);
    expect(forgedRead.status).toBe(403);
    expect(await crossRead.json()).toEqual(await forgedRead.json());

    // User A cannot mutate Birch settings
    const crossPatch = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/settings`, {
        method: 'PATCH',
        headers: {
          Cookie: sessionA.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': sessionA.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ diagnosticsEnabled: false }),
      }),
      env,
    );
    expect(crossPatch.status).toBe(403);

    // User A initially accesses Alder
    const alderOk = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(alderOk.status).toBe(200);

    // Revoke User A's Manage Server bit on Alder -> next check fails closed immediately
    userAGuilds = [
      {
        id: ALDER_ID,
        name: 'Alder Staging',
        icon: null,
        owner: false,
        permissions: '0',
      },
    ];
    const alderAfterRevoke = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(alderAfterRevoke.status).toBe(403);
  });

  it('fails closed when Discord API is unavailable, preserves lastSuccessfulCheckAt on 429 rate limits, and provides minimal install URL when bot is not installed', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const sessionA = await signInUser('code-user-a');

    // Successful check records lastSuccessfulCheckAt in D1
    const healthyResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(healthyResp.status).toBe(200);
    const healthyJson = (await healthyResp.json()) as {
      botAccess: { lastSuccessfulCheckAt: string | null };
    };
    const recordedSuccessAt = healthyJson.botAccess.lastSuccessfulCheckAt;
    expect(recordedSuccessAt).toBeTruthy();

    // 429 rate limit on bot guild probe -> returns unavailable without overwriting lastSuccessfulCheckAt
    botGuildStatusOverride = 429;
    const rateLimitedResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(rateLimitedResp.status).toBe(200);
    const rateLimitedJson = (await rateLimitedResp.json()) as {
      botAccess: {
        installationStatus: string;
        lastSuccessfulCheckAt: string | null;
        summary: string;
      };
    };
    expect(rateLimitedJson.botAccess.installationStatus).toBe('unavailable');
    expect(rateLimitedJson.botAccess.lastSuccessfulCheckAt).toBe(recordedSuccessAt);
    expect(rateLimitedJson.botAccess.summary).toContain('12s');
    botGuildStatusOverride = null;

    // Bot removed from Alder -> not_installed + server-specific invite URL with Administrator
    botInstalledGuildIds.delete(ALDER_ID);
    const notInstalledResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(notInstalledResp.status).toBe(200);
    const notInstalledJson = (await notInstalledResp.json()) as {
      botAccess: { installationStatus: string };
      installSupport: {
        canGenerateInvite: boolean;
        inviteUrl: string | null;
        requestedPermissionsBitfield: string;
      };
    };
    expect(notInstalledJson.botAccess.installationStatus).toBe('not_installed');
    expect(notInstalledJson.installSupport.canGenerateInvite).toBe(true);
    expect(notInstalledJson.installSupport.requestedPermissionsBitfield).toBe('8');
    const invite = new URL(notInstalledJson.installSupport.inviteUrl!);
    expect(invite.searchParams.get('guild_id')).toBe(ALDER_ID);
    expect(invite.searchParams.get('permissions')).toBe('8');
    expect(invite.searchParams.get('disable_guild_select')).toBe('true');

    // Discord API outage on user guilds -> 503 fail closed
    discordGuildsStatus = 503;
    const outageResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(outageResp.status).toBe(503);
  });

  it('serves GET /api/guilds/:id/roles with hierarchy, cross-guild isolation, revoked authority check, and non-Admin channel hiding', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const sessionA = await signInUser('code-user-a');
    const sessionB = await signInUser('code-user-b');

    // Cross-guild isolation & uniform 403 on /roles
    const crossRoles = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/roles`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    const forgedRoles = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${FORGED_ID}/roles`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(crossRoles.status).toBe(403);
    expect(forgedRoles.status).toBe(403);
    expect(await crossRoles.json()).toEqual(await forgedRoles.json());

    // User B (Manage Server only, NOT Admin/Owner) views Birch roles -> secret-staff-lounge must NEVER be disclosed
    const birchRolesResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/roles`, {
        headers: { Cookie: sessionB.sessionCookie },
      }),
      env,
    );
    expect(birchRolesResp.status).toBe(200);
    const birchRolesJson = (await birchRolesResp.json()) as {
      installationStatus: string;
      channelCoverage: { status: string; checkedVisibleChannels: number };
      deliveryChannels?: { name: string; canSend: boolean; canEmbed: boolean; canAttach: boolean; canManageWebhooks: boolean }[];
      roles: Array<{
        name: string;
        hierarchyRelation: string;
        manageability: string;
        channelOverwrites: Array<{ channelName: string }>;
      }>;
    };
    expect(birchRolesJson.installationStatus).toBe('installed');
    expect(birchRolesJson.channelCoverage.status).toBe('partial_verified');
    expect(birchRolesJson.channelCoverage.checkedVisibleChannels).toBe(1);
    expect(birchRolesJson.deliveryChannels).toEqual([expect.objectContaining({
      name: 'general', canSend: true, canEmbed: true, canAttach: true, canManageWebhooks: true,
    })]);
    expect(birchRolesJson.roles.map((r) => r.name)).toEqual([
      'Community Admin',
      'Intendant',
      'Event Crew',
      '@everyone',
    ]);
    const eventCrew = birchRolesJson.roles.find((r) => r.name === 'Event Crew');
    expect(eventCrew?.manageability).toBe('manageable');
    expect(eventCrew?.channelOverwrites.map((c) => c.channelName)).toEqual(['general']);
    expect(JSON.stringify(birchRolesJson)).not.toContain('secret-staff-lounge');

    // Revoke User B authority -> /roles fails closed immediately
    userBGuilds = [
      {
        id: BIRCH_ID,
        name: 'Birch Staging',
        icon: null,
        owner: false,
        permissions: '0',
      },
    ];
    const revokedRolesResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/roles`, {
        headers: { Cookie: sessionB.sessionCookie },
      }),
      env,
    );
    expect(revokedRolesResp.status).toBe(403);

    // Rate limit on /roles returns unavailable + retryAfterSeconds
    botGuildStatusOverride = 429;
    const rateLimitedRolesResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/roles`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(rateLimitedRolesResp.status).toBe(200);
    const rateLimitedRolesJson = (await rateLimitedRolesResp.json()) as {
      installationStatus: string;
      rateLimited: boolean;
      retryAfterSeconds: number | null;
    };
    expect(rateLimitedRolesJson.installationStatus).toBe('unavailable');
    expect(rateLimitedRolesJson.rateLimited).toBe(true);
    expect(rateLimitedRolesJson.retryAfterSeconds).toBe(12);
    botGuildStatusOverride = null;

    // Bot removed from Alder -> /roles reports not_installed cleanly
    botInstalledGuildIds.delete(ALDER_ID);
    const missingBotRolesResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/roles`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(missingBotRolesResp.status).toBe(200);
    const missingBotRolesJson = (await missingBotRolesResp.json()) as {
      installationStatus: string;
    };
    expect(missingBotRolesJson.installationStatus).toBe('not_installed');
  });

  it('verifies Discord PING, rejects invalid signatures with zero D1 writes, deduplicates /intendant check, and respects disabled Diagnostics', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const ts = String(Math.floor(nowMs / 1000));

    // Invalid signature -> 401 and zero audit rows
    const invalidSigResp = await handler.fetch(
      new Request('https://staging.example.workers.dev/interactions', {
        method: 'POST',
        headers: {
          'X-Signature-Ed25519': '00'.repeat(64),
          'X-Signature-Timestamp': ts,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ type: 1 }),
      }),
      env,
    );
    expect(invalidSigResp.status).toBe(401);

    // Valid PING -> PONG
    const pingBody = JSON.stringify({ type: 1 });
    const pingSig = await signDiscordRequest(privateKey, ts, pingBody);
    const pingResp = await handler.fetch(
      new Request('https://staging.example.workers.dev/interactions', {
        method: 'POST',
        headers: {
          'X-Signature-Ed25519': pingSig,
          'X-Signature-Timestamp': ts,
          'Content-Type': 'application/json',
        },
        body: pingBody,
      }),
      env,
    );
    expect(pingResp.status).toBe(200);
    expect(await pingResp.json()).toEqual({ type: 1 });

    // Valid /intendant check on Alder
    const interactionId = '700000000000000001';
    const checkBody = JSON.stringify({
      id: interactionId,
      type: 2,
      guild_id: ALDER_ID,
      data: { name: 'intendant', options: [{ name: 'check', type: 1 }] },
      member: {
        permissions: String(1n << 5n),
        user: { id: '500000000000000001', username: 'alice_alder', global_name: 'Alice' },
      },
    });
    const checkSig = await signDiscordRequest(privateKey, ts, checkBody);

    const checkResp1 = await handler.fetch(
      new Request('https://staging.example.workers.dev/interactions', {
        method: 'POST',
        headers: {
          'X-Signature-Ed25519': checkSig,
          'X-Signature-Timestamp': ts,
          'Content-Type': 'application/json',
        },
        body: checkBody,
      }),
      env,
    );
    expect(checkResp1.status).toBe(200);
    const checkJson1 = (await checkResp1.json()) as {
      type: number;
      data: { flags: number; content: string };
    };
    expect(checkJson1.type).toBe(4);
    expect(checkJson1.data.flags).toBe(64);
    expect(checkJson1.data.content).toContain('Outcome: ok');

    // Duplicate delivery with same interaction ID -> zero duplicate audit records
    const checkResp2 = await handler.fetch(
      new Request('https://staging.example.workers.dev/interactions', {
        method: 'POST',
        headers: {
          'X-Signature-Ed25519': checkSig,
          'X-Signature-Timestamp': ts,
          'Content-Type': 'application/json',
        },
        body: checkBody,
      }),
      env,
    );
    expect(checkResp2.status).toBe(200);
    const countRow = await db
      .prepare('SELECT COUNT(*) as count FROM guild_audit_events WHERE guild_id = ?')
      .bind(ALDER_ID)
      .first<{ count: number }>();
    expect(countRow?.count).toBe(1);

    // Disable Diagnostics via authenticated User A -> next /intendant check records disabled without bot probe
    const sessionA = await signInUser('code-user-a');
    const disableResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/settings`, {
        method: 'PATCH',
        headers: {
          Cookie: sessionA.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': sessionA.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ diagnosticsEnabled: false }),
      }),
      env,
    );
    expect(disableResp.status).toBe(200);

    botGuildFetchCount = 0;
    const disabledCheckBody = JSON.stringify({
      id: '700000000000000002',
      type: 2,
      guild_id: ALDER_ID,
      data: { name: 'intendant', options: [{ name: 'check', type: 1 }] },
      member: {
        permissions: String(1n << 5n),
        user: { id: '500000000000000001', username: 'alice_alder', global_name: 'Alice' },
      },
    });
    const disabledSig = await signDiscordRequest(privateKey, ts, disabledCheckBody);
    const disabledResp = await handler.fetch(
      new Request('https://staging.example.workers.dev/interactions', {
        method: 'POST',
        headers: {
          'X-Signature-Ed25519': disabledSig,
          'X-Signature-Timestamp': ts,
          'Content-Type': 'application/json',
        },
        body: disabledCheckBody,
      }),
      env,
    );
    expect(disabledResp.status).toBe(200);
    const disabledJson = (await disabledResp.json()) as { data: { content: string } };
    expect(disabledJson.data.content).toContain('disabled');
    expect(botGuildFetchCount).toBe(0);

    // /intendant preview returns an ephemeral preview of saved announcement settings with zero Discord channel writes
    const base = 'https://staging.example.workers.dev';
    const ownerHeaders = {
      Cookie: sessionA.sessionCookie, Origin: base, 'X-CSRF-Token': sessionA.csrfToken, 'Content-Type': 'application/json',
    };
    const previewChannel = `${ALDER_ID.slice(0, 15)}901`;
    const saved = await handler.fetch(new Request(`${base}/api/guilds/${ALDER_ID}/announcements`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        defaultEvent: true, kind: 'join', name: 'Welcome', channelId: previewChannel, enabled: false, waitForScreening: true,
        message: { mode: 'plain', draft: { content: 'Welcome {user.name} to {guild.name}!', embeds: [], linkButtons: [], attachments: [], componentsV2: [] } },
      }),
    }), env);
    expect(saved.status).toBe(201);

    const previewBody = JSON.stringify({
      id: '700000000000000003',
      type: 2,
      guild_id: ALDER_ID,
      data: { name: 'intendant', options: [{ name: 'preview', type: 1, options: [{ name: 'event', value: 'join' }] }] },
      member: {
        permissions: String(1n << 5n),
        user: { id: '500000000000000001', username: 'alice_alder', global_name: 'Alice' },
      },
    });
    const previewSig = await signDiscordRequest(privateKey, ts, previewBody);
    const previewResp = await handler.fetch(new Request(`${base}/interactions`, {
      method: 'POST',
      headers: {
        'X-Signature-Ed25519': previewSig,
        'X-Signature-Timestamp': ts,
        'Content-Type': 'application/json',
      },
      body: previewBody,
    }), env);
    expect(previewResp.status).toBe(200);
    const previewJson = (await previewResp.json()) as { type: number; data: { flags: number; content: string } };
    expect(previewJson.type).toBe(4);
    expect(previewJson.data.flags).toBe(64);
    expect(previewJson.data.content).toContain('Welcome preview');
    expect(previewJson.data.content).toContain('Welcome Alice to Alder Staging!');
    expect(channelMessagePostCount).toBe(0);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM announcement_deliveries').first()).toEqual({ count: 0 });
  });

  it('serves GET /api/install-url cleanly, gates guild-specific invites by live authority, and keeps /api/auth/login OAuth scopes separate', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });

    // Login OAuth remains strictly identify + guilds (never bot install scopes)
    const loginResp = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/auth/login'),
      env,
    );
    expect(loginResp.status).toBe(302);
    const loginUrl = new URL(loginResp.headers.get('location')!);
    expect(loginUrl.searchParams.get('scope')).toBe('identify guilds');
    expect(loginUrl.searchParams.get('permissions')).toBeNull();

    // Unauthenticated general install URLs work without a selected server
    const generalResp = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/install-url'),
      env,
    );
    expect(generalResp.status).toBe(200);
    const generalText = await generalResp.text();
    expect(generalText).not.toContain(env.DISCORD_CLIENT_SECRET!);
    expect(generalText).not.toContain(env.DISCORD_BOT_TOKEN!);
    expect(generalText).not.toContain(env.SESSION_SECRET!);
    expect(generalText).not.toContain(env.TOKEN_ENCRYPTION_KEY!);

    const generalJson = JSON.parse(generalText) as {
      configured: boolean;
      canGenerateInvite: boolean;
      guildId: string | null;
      integrationType: number;
      scopes: string[];
      adminUrl: string | null;

      adminPermissionsBitfield: string;

    };
    expect(generalJson.configured).toBe(true);
    expect(generalJson.canGenerateInvite).toBe(true);
    expect(generalJson.guildId).toBeNull();
    expect(generalJson.integrationType).toBe(0);
    expect(generalJson.scopes).toEqual(['bot', 'applications.commands']);
    expect(generalJson.adminPermissionsBitfield).toBe('8');
    expect(generalJson).not.toHaveProperty('limitedUrl');

    const adminUrl = new URL(generalJson.adminUrl!);
    expect(adminUrl.origin + adminUrl.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(adminUrl.searchParams.get('client_id')).toBe('111111111111111111');
    expect(adminUrl.searchParams.get('integration_type')).toBe('0');
    expect(adminUrl.searchParams.get('scope')).toBe('bot applications.commands');
    expect(adminUrl.searchParams.get('permissions')).toBe('8');
    expect(adminUrl.searchParams.get('guild_id')).toBeNull();
    expect(adminUrl.searchParams.get('disable_guild_select')).toBeNull();

    // Invalid mode or guild snowflake fails validation cleanly
    const badModeResp = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/install-url?mode=owner'),
      env,
    );
    expect(badModeResp.status).toBe(400);

    const badGuildResp = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/install-url?guildId=not-a-snowflake'),
      env,
    );
    expect(badGuildResp.status).toBe(400);

    // Server-specific install URL requires authenticated Manage Server authority
    const unauthGuildResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/install-url?guildId=${ALDER_ID}`),
      env,
    );
    expect(unauthGuildResp.status).toBe(401);

    const sessionA = await signInUser('code-user-a');

    // Authorized server returns locked guild_id + disable_guild_select=true
    const alderInviteResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/install-url?guildId=${ALDER_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(alderInviteResp.status).toBe(200);
    const alderInviteJson = (await alderInviteResp.json()) as {
      guildId: string | null;
      adminUrl: string | null;

    };
    expect(alderInviteJson.guildId).toBe(ALDER_ID);
    const alderAdmin = new URL(alderInviteJson.adminUrl!);

    expect(alderAdmin.searchParams.get('guild_id')).toBe(ALDER_ID);
    expect(alderAdmin.searchParams.get('disable_guild_select')).toBe('true');
    expect(alderAdmin.searchParams.get('permissions')).toBe('8');




    // Mode filter returns matching single URL
    const limitedModeResp = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/install-url?guildId=${ALDER_ID}&mode=limited`,
        { headers: { Cookie: sessionA.sessionCookie } },
      ),
      env,
    );
    expect(limitedModeResp.status).toBe(400);

    // Cross-guild or forged guildId is rejected uniformly with 403
    const crossGuildResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/install-url?guildId=${BIRCH_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    const forgedGuildResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/install-url?guildId=${FORGED_ID}`, {
        headers: { Cookie: sessionA.sessionCookie },
      }),
      env,
    );
    expect(crossGuildResp.status).toBe(403);
    expect(forgedGuildResp.status).toBe(403);
    expect(await crossGuildResp.json()).toEqual(await forgedGuildResp.json());

    // Missing DISCORD_CLIENT_ID degrades cleanly without crashing or leaking secrets
    const unconfiguredResp = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/install-url'),
      { ...env, DISCORD_CLIENT_ID: undefined },
    );
    expect(unconfiguredResp.status).toBe(200);
    const unconfiguredJson = (await unconfiguredResp.json()) as {
      configured: boolean;
      canGenerateInvite: boolean;
      adminUrl: string | null;

    };
    expect(unconfiguredJson.configured).toBe(false);
    expect(unconfiguredJson.canGenerateInvite).toBe(false);
    expect(unconfiguredJson.adminUrl).toBeNull();

  });

  it('recovers a server absent from the OAuth list only after verifying the signed-in manager', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const alice = await signInUser('code-user-a');
    const bob = await signInUser('code-user-b');
    userAGuilds = [];
    userBGuilds = [];
    const request = (path: string, sessionCookie: string) => handler.fetch(
      new Request('https://staging.example.workers.dev' + path, { headers: { Cookie: sessionCookie } }), env,
    );
    expect(await (await request('/api/guilds', alice.sessionCookie)).json()).toEqual({ guilds: [] });
    const lookup = '/api/guilds?serverId=' + ALDER_ID;
    const recovered = await request(lookup, alice.sessionCookie);
    expect(recovered.status).toBe(200);
    expect(await recovered.json()).toMatchObject({ guilds: [{ id: ALDER_ID, authorityReason: 'owner' }] });
    expect(await (await request(lookup, bob.sessionCookie)).json()).toEqual({ guilds: [] });
    const detail = await request('/api/guilds/' + ALDER_ID, alice.sessionCookie);
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({ botAccess: { installationStatus: 'installed', hasAdministratorGrant: true } });
    botHasAdmin = false;
    expect(await (await request('/api/guilds/' + ALDER_ID, alice.sessionCookie)).json())
      .toMatchObject({ botAccess: { installationStatus: 'installed', hasAdministratorGrant: false }, guild: { diagnosticStatus: 'missing_permissions' } });
    discordGuildsStatus = 429;
    expect((await request(lookup, alice.sessionCookie)).status).toBe(503);
  });

  it('checks top-role placement with one Discord inspection per diagnostic refresh', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const alice = await signInUser('code-user-a');
    const refresh = () => handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/diagnostics/refresh`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
        },
      }),
      env,
    );
    botGuildFetchCount = 0;
    const before = await refresh();
    expect(before.status).toBe(200);
    expect(await before.json()).toMatchObject({
      botAccess: {
        hasAdministratorGrant: true,
        roleHierarchy: {
          highestBotRoleName: 'Intendant',
          highestServerRoleName: 'Community Admin',
          rolesAboveBot: 1,
        },
      },
      attention: expect.arrayContaining([expect.objectContaining({ id: 'bot-role-not-first' })]),
    });
    expect(botGuildFetchCount).toBe(1);

    botRolePosition = 4;
    const after = await refresh();
    expect(after.status).toBe(200);
    const ready = await after.json();
    expect(ready).toMatchObject({
      botAccess: { roleHierarchy: { highestServerRoleName: 'Intendant', rolesAboveBot: 0 } },
    });
    expect(ready).not.toMatchObject({
      attention: expect.arrayContaining([expect.objectContaining({ id: 'bot-role-not-first' })]),
    });
    expect(botGuildFetchCount).toBe(2);
  });

  it('never imports fixture data or mock auth into production entry points or Worker code', () => {
    const mainSource = fs.readFileSync(
      path.resolve(import.meta.dirname, '../src/main.tsx'),
      'utf-8',
    );
    const workerSource = fs.readFileSync(
      path.resolve(import.meta.dirname, '../worker/index.ts'),
      'utf-8',
    );
    const viteConfig = fs.readFileSync(
      path.resolve(import.meta.dirname, '../vite.config.ts'),
      'utf-8',
    );

    expect(mainSource).not.toContain('fixture');
    expect(workerSource).not.toContain('fixture');
    expect(viteConfig).not.toContain('fixture');
  });

  it('binds safe OAuth returnTo paths and rejects external or protocol-relative redirects', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });

    const validReturn = `/app/servers/${ALDER_ID}/issues?severity=warning`;
    const loginValid = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/auth/login?returnTo=${encodeURIComponent(validReturn)}`,
      ),
      env,
    );
    const stateValid = new URL(loginValid.headers.get('location')!).searchParams.get('state')!;
    const nonceValid = extractCookies(loginValid).intendant_oauth_nonce;
    const cbValid = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/auth/callback?code=code-user-a&state=${encodeURIComponent(stateValid)}`,
        { headers: { Cookie: `intendant_oauth_nonce=${encodeURIComponent(nonceValid)}` } },
      ),
      env,
    );
    expect(cbValid.status).toBe(302);
    expect(cbValid.headers.get('location')).toBe(
      `https://staging.example.workers.dev${validReturn}`,
    );

    // Malicious external returnTo is sanitized back to /
    const loginEvil = await handler.fetch(
      new Request(
        'https://staging.example.workers.dev/api/auth/login?returnTo=//evil.example/steal',
      ),
      env,
    );
    const stateEvil = new URL(loginEvil.headers.get('location')!).searchParams.get('state')!;
    const nonceEvil = extractCookies(loginEvil).intendant_oauth_nonce;
    const cbEvil = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/auth/callback?code=code-user-a&state=${encodeURIComponent(stateEvil)}`,
        { headers: { Cookie: `intendant_oauth_nonce=${encodeURIComponent(nonceEvil)}` } },
      ),
      env,
    );
    expect(cbEvil.status).toBe(302);
    expect(cbEvil.headers.get('location')).toBe('https://staging.example.workers.dev/');
  });

  it('persists guild_issues lifecycle, preserves stale issues on Discord 429, isolates ack/reopen across servers, and gates Discord native audit log', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const alice = await signInUser('code-user-a');
    const bob = await signInUser('code-user-b');

    // Initial check on Alder produces open bot-role-not-first issue
    const refresh1 = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/diagnostics/refresh`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
        },
      }),
      env,
    );
    const detail1 = (await refresh1.json()) as {
      issues: Array<{ id: string; ruleKey: string; status: string; stale: boolean }>;
    };
    const roleIssue = detail1.issues.find((i) => i.ruleKey === 'bot-role-not-first');
    expect(roleIssue?.status).toBe('open');

    // Acknowledge issue via Alice -> persists acknowledged
    const ackResp = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/issues/${roleIssue!.id}/acknowledge`,
        {
          method: 'POST',
          headers: {
            Cookie: alice.sessionCookie,
            Origin: 'https://staging.example.workers.dev',
            'X-CSRF-Token': alice.csrfToken,
          },
        },
      ),
      env,
    );
    expect(ackResp.status).toBe(200);
    const ackJson = (await ackResp.json()) as { issue: { status: string } };
    expect(ackJson.issue.status).toBe('acknowledged');

    // Cross-guild Bob cannot reopen Alice's issue
    const crossReopen = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/issues/${roleIssue!.id}/reopen`,
        {
          method: 'POST',
          headers: {
            Cookie: bob.sessionCookie,
            Origin: 'https://staging.example.workers.dev',
            'X-CSRF-Token': bob.csrfToken,
          },
        },
      ),
      env,
    );
    expect(crossReopen.status).toBe(403);

    // Fix role hierarchy -> issue resolves; regress role hierarchy -> reopens
    botRolePosition = 4;
    await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/diagnostics/refresh`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
        },
      }),
      env,
    );
    botRolePosition = 2;
    const regressed = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/diagnostics/refresh`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
        },
      }),
      env,
    );
    const regressedJson = (await regressed.json()) as { issues: Array<{ id: string; status: string }> };
    expect(regressedJson.issues.find((i) => i.id === roleIssue!.id)?.status).toBe('reopened');

    // Discord 429 during refresh marks persisted issues stale instead of auto-resolving
    botGuildStatusOverride = 429;
    const rateLimited = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}`, {
        headers: { Cookie: alice.sessionCookie },
      }),
      env,
    );
    const rateLimitedJson = (await rateLimited.json()) as { issues: Array<{ id: string; stale: boolean; status: string }> };
    const staleRoleIssue = rateLimitedJson.issues.find((i) => i.id === roleIssue!.id);
    expect(staleRoleIssue?.stale).toBe(true);
    expect(staleRoleIssue?.status).toBe('reopened');
    botGuildStatusOverride = null;

    // Discord native audit log works when permitted and returns missing_permissions on 403
    const auditOk = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/discord-audit-log`, {
        headers: { Cookie: alice.sessionCookie },
      }),
      env,
    );
    expect(auditOk.status).toBe(200);
    const auditResult = await auditOk.json() as { status: string; entries: Array<Record<string, unknown>> };
    expect(auditResult).toMatchObject({ status: 'available', entries: [{
      id: '880000000000000001',
      rolePermissionDelta: { granted: ['Administrator'], removed: ['Manage Messages'], otherBitsChanged: false },
    }] });
    expect(auditResult.entries[0]).not.toHaveProperty('changes');

    discordAuditLogStatusOverride = 403;
    const auditMissing = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/discord-audit-log`, {
        headers: { Cookie: alice.sessionCookie },
      }),
      env,
    );
    expect(auditMissing.status).toBe(200);
    expect(await auditMissing.json()).toMatchObject({ status: 'missing_permissions' });
  });

  it('enforces safe notification delivery, blocks unsafe mentions, requires reconciliation on ambiguous sends, and never triggers sends on GET', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const alice = await signInUser('code-user-a');
    const bob = await signInUser('code-user-b');
    const generalChannelId = `${ALDER_ID.slice(0, 15)}901`;

    // GET never dispatches outbound channel messages
    const ws1 = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/notifications`, {
        headers: { Cookie: alice.sessionCookie },
      }),
      env,
    );
    expect(ws1.status).toBe(200);
    expect(channelMessagePostCount).toBe(0);

    // Cross-guild notification access denied
    const crossWs = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/notifications`, {
        headers: { Cookie: bob.sessionCookie },
      }),
      env,
    );
    expect(crossWs.status).toBe(403);

    // Reject @everyone in allowRoleMentions
    const unsafeMention = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/notifications/preferences`, {
        method: 'PATCH',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ allowRoleMentions: [ALDER_ID] }),
      }),
      env,
    );
    expect(unsafeMention.status).toBe(400);

    // Sending while staff-channel delivery disabled is blocked cleanly (409)
    const blockedSend = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/notifications/test`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ category: 'test', channelId: generalChannelId }),
      }),
      env,
    );
    expect(blockedSend.status).toBe(409);
    expect(channelMessagePostCount).toBe(0);

    // Enable staff channel + verified role -> test send succeeds with safe allowed_mentions
    const roleId = `${ALDER_ID.slice(0, 15)}101`;
    await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/notifications/preferences`, {
        method: 'PATCH',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          staffChannelEnabled: true,
          staffChannelId: generalChannelId,
          staffChannelName: 'general',
          allowRoleMentions: [roleId],
        }),
      }),
      env,
    );

    const okSend = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/notifications/test`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ category: 'test', channelId: generalChannelId }),
      }),
      env,
    );
    expect(okSend.status).toBe(200);
    expect(channelMessagePostCount).toBe(1);
    expect(lastPostedChannelMessageBody?.allowed_mentions).toEqual({
      parse: [],
      roles: [roleId],
    });

    // Ambiguous 500 outcome creates ambiguous delivery & blocks duplicate automatic retries until reconciled
    channelMessageStatusOverride = 500;
    const ambigResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/notifications/deliver`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ category: 'digest', channelId: generalChannelId, transitionDedupeKey: 'digest-alder-1' }),
      }),
      env,
    );
    expect(ambigResp.status).toBe(502);
    const ambigJson = (await ambigResp.json()) as { deliveries: Array<{ id: string; status: string }> };
    const ambigRow = ambigJson.deliveries.find((d) => d.status === 'ambiguous');
    expect(ambigRow).toBeTruthy();

    const blockedRetry = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/notifications/deliver`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ category: 'digest', channelId: generalChannelId, transitionDedupeKey: 'digest-alder-1' }),
      }),
      env,
    );
    expect(blockedRetry.status).toBe(409);

    const reconcileResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/notifications/test`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          category: 'test',
          reconcileAction: 'mark_confirmed',
          reconcileDeliveryId: ambigRow!.id,
        }),
      }),
      env,
    );
    expect(reconcileResp.status).toBe(200);
  });

  it('enforces viewer-visible channel scope on members access explainer and validates appearance writes', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const alice = await signInUser('code-user-a');
    const bob = await signInUser('code-user-b');
    const visibleChannelId = `${BIRCH_ID.slice(0, 15)}901`;
    const hiddenChannelId = `${BIRCH_ID.slice(0, 15)}902`;

    // Members endpoint on Birch (non-owner Bob) returns visibleChannels without secret-staff-lounge
    const membersResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/members`, {
        headers: { Cookie: bob.sessionCookie },
      }),
      env,
    );
    expect(membersResp.status).toBe(200);
    const membersJson = (await membersResp.json()) as {
      status: string;
      visibleChannels: Array<{ id: string; name: string }>;
    };
    expect(membersJson.status).toBe('available');
    expect(membersJson.visibleChannels.map((c) => c.name)).toEqual(['general']);

    // Channel access explainer succeeds on visible channel and denies hidden channel
    const accessOk = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/members/500000000000000001/access?channelId=${visibleChannelId}`,
        { headers: { Cookie: bob.sessionCookie } },
      ),
      env,
    );
    expect(accessOk.status).toBe(200);
    expect(await accessOk.json()).toMatchObject({ effectiveViewChannel: true, effectiveSendMessages: true });

    const accessHidden = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/members/500000000000000001/access?channelId=${hiddenChannelId}`,
        { headers: { Cookie: bob.sessionCookie } },
      ),
      env,
    );
    expect(accessHidden.status).toBe(403);

    // Missing GUILD_MEMBERS intent degrades honestly
    membersListStatusOverride = 403;
    const missingIntentResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/members`, {
        headers: { Cookie: alice.sessionCookie },
      }),
      env,
    );
    expect(missingIntentResp.status).toBe(200);
    expect(await missingIntentResp.json()).toMatchObject({ status: 'missing_intent_or_permissions' });

    // Appearance rejects SVG/HTTP asset URLs, versions saves/resets, and gates botNickname on Administrator
    const badSvg = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/appearance`, {
        method: 'PATCH',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ customBackgroundUrl: 'https://cdn.example.com/payload.svg' }),
      }),
      env,
    );
    expect(badSvg.status).toBe(400);

    const saveAppearance = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/appearance`, {
        method: 'PATCH',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          presetId: 'charcoal_contrast',
          avatarFrame: 'square_bordered',
          botNickname: 'Alder Bot',
        }),
      }),
      env,
    );
    expect(saveAppearance.status).toBe(200);
    const savedAppJson = (await saveAppearance.json()) as { settings: { version: number; presetId: string } };
    expect(savedAppJson.settings.presetId).toBe('charcoal_contrast');
    expect(savedAppJson.settings.version).toBe(2);

    // Without Administrator, botNickname update is denied 409
    botHasAdmin = false;
    const blockedNick = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/appearance`, {
        method: 'PATCH',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ botNickname: 'No Admin' }),
      }),
      env,
    );
    expect(blockedNick.status).toBe(409);

    const resetApp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/appearance/reset`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
        },
      }),
      env,
    );
    expect(resetApp.status).toBe(200);
    expect(await resetApp.json()).toMatchObject({
      settings: { presetId: 'neutral_graphite', version: 3 },
    });
  });


  it('sends standalone Studio drafts with immutable receipts and no saved templates', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const alice = await signInUser('code-user-a');
    const bob = await signInUser('code-user-b');
    const channelId = ALDER_ID.slice(0, 15) + '901';
    const url = 'https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/embeds/publish';
    const post = (data: unknown, actor = alice, csrfToken = actor.csrfToken) => handler.fetch(new Request(url, {
      method: 'POST',
      headers: { Cookie: actor.sessionCookie, Origin: new URL(url).origin,
        'X-CSRF-Token': csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }), env);
    const classic = {
      draft: { content: 'Hello {{server.name}}', embeds: [], componentsV2: [], linkButtons: [], attachments: [] },
      messageMode: 'classic', channelId, senderMode: 'bot', idempotencyKey: 'compose-test',
      isTest: true, allowedRoleIds: ['111111111111111111'],
    };
    expect((await post(null)).status).toBe(400);
    expect((await post(classic, bob)).status).toBe(403);
    expect((await post(classic, alice, 'invalid-csrf')).status).toBe(403);
    expect((await post({ ...classic, idempotencyKey: undefined })).status).toBe(400);
    expect((await post({ ...classic, templateId: 'fake' })).status).toBe(400);
    expect((await post({ ...classic, threadId: 'invalid-thread' })).status).toBe(400);
    const foreignChannel = BIRCH_ID.slice(0, 15) + '901';
    expect((await post({ ...classic, channelId: foreignChannel })).status).toBe(403);
    const broadMentions = await post({ ...classic, allowedRoleIds: [ALDER_ID] });
    expect(broadMentions.status).toBe(400);
    expect(await broadMentions.json()).toMatchObject({ code: 'UNSAFE_MENTIONS_BLOCKED' });
    const malformed = await post({ ...classic, draft: { ...classic.draft, embeds: [null] } });
    expect(malformed.status).toBe(400);
    expect(channelMessagePostCount).toBe(0);

    const sent = await post(classic);
    expect(sent.status).toBe(200);
    const { publication } = await sent.json() as { publication: { id: string } };
    expect(publication).toMatchObject({
      templateId: expect.stringMatching(/^compose_/), isTest: true, channelId,
      revisionVersion: 0, status: 'sent', discordMessageUrl: expect.stringContaining('/' + channelId + '/'),
    });
    expect(lastPostedChannelMessageBody).toMatchObject({
      content: expect.stringMatching(/^Hello Alder/), allowed_mentions: { parse: [], roles: [] },
    });
    const replay = await post({ ...classic, draft: { ...classic.draft, content: 'Changed locally' } });
    expect(await replay.json()).toMatchObject({ ok: true, deduplicated: true, publication: { id: publication.id } });
    expect(channelMessagePostCount).toBe(1);

    expect(await db.prepare('SELECT COUNT(*) AS total FROM embed_templates').first()).toEqual({ total: 0 });
    expect(await db.prepare('SELECT COUNT(*) AS total FROM embed_template_revisions').first()).toEqual({ total: 0 });
    expect(await db.prepare('SELECT payload_snapshot_json FROM embed_publications WHERE id = ?')
      .bind(publication.id).first('payload_snapshot_json')).toContain('Hello Alder');

    channelMessageStatusOverride = 500;
    const v2 = {
      ...classic, idempotencyKey: 'compose-v2', isTest: false, messageMode: 'components_v2',
      draft: { ...classic.draft, content: '', componentsV2: [{ id: 'v2', type: 'text_display', content: 'Component message' }] },
    };
    const uncertain = await post(v2);
    expect(uncertain.status).toBe(502);
    expect(await uncertain.json()).toMatchObject({ publication: { status: 'ambiguous', messageMode: 'components_v2' } });
    expect(lastPostedChannelMessageBody).toMatchObject({
      flags: 32768, components: [{ type: 10, content: 'Component message' }],
    });
    channelMessageStatusOverride = null;
    const blocked = await post({ ...v2, reconcileAction: 'retry_after_reconcile' });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ code: 'DELIVERY_RECONCILIATION_REQUIRED' });
    expect(channelMessagePostCount).toBe(2);
  });

  it('supports Embed Studio CRUD, portable exports, managed & verified webhooks without token leaks, Classic/V2 edit protection, and botProfile verification', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const alice = await signInUser('code-user-a');
    const bob = await signInUser('code-user-b');
    const alderChannel = `${ALDER_ID.slice(0, 15)}901`;
    const birchChannel = `${BIRCH_ID.slice(0, 15)}901`;

    // 1. Starter templates load and isolate per guild
    const wsA = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/embeds`, {
        headers: { Cookie: alice.sessionCookie },
      }),
      env,
    );
    expect(wsA.status).toBe(200);
    const wsAJson = (await wsA.json()) as {
      templates: Array<{ id: string; messageMode: string; publishedRevisionId: string | null }>;
    };
    expect(wsAJson.templates.length).toBeGreaterThanOrEqual(2);
    const alderTemplate = wsAJson.templates[0];

    // Bob (Birch) cannot read/mutate/export Alice's template
    const crossExport = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/embeds/templates/${alderTemplate.id}/export`,
        { headers: { Cookie: bob.sessionCookie } },
      ),
      env,
    );
    expect(crossExport.status).toBe(403);

    // 2. Managed webhook creation stores AES-GCM encrypted token & never leaks raw token
    const managedHookResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/webhooks/managed`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ channelId: alderChannel, name: 'Alder Relay Hook' }),
      }),
      env,
    );
    expect(managedHookResp.status).toBe(201);
    const managedHookText = await managedHookResp.text();
    expect(managedHookText).not.toContain('super-secret-managed-webhook-token');
    const managedHookJson = JSON.parse(managedHookText) as { webhook: { id: string } };

    const appearanceUrl = `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/appearance`;

    const appearanceReadPaths: string[] = [];
    const appearanceHandler = createWorkerHandler({ fetcher: (input, init) => {
      const discord = new URL(String(input));
      const guildPath = '/api/v10/guilds/' + ALDER_ID;
      if (discord.hostname === 'discord.com' && discord.pathname.startsWith(guildPath)) appearanceReadPaths.push(discord.pathname);
      return mockFetcher(input, init);
    } });
    const readAppearance = (sessionCookie: string) => appearanceHandler.fetch(new Request(appearanceUrl, {
      headers: { Cookie: sessionCookie },
    }), env);
    const appearance = await readAppearance(alice.sessionCookie);
    expect(appearance.status).toBe(200);
    expect(appearanceReadPaths).toEqual([
      '/api/v10/guilds/' + ALDER_ID, '/api/v10/guilds/' + ALDER_ID + '/members/' + env.DISCORD_CLIENT_ID,
    ]);
    const appearanceText = await appearance.text();
    expect(JSON.parse(appearanceText).webhookOptions).toEqual([
      { id: managedHookJson.webhook.id, name: 'Alder Relay Hook' },
    ]);
    expect(appearanceText).not.toContain('super-secret-managed-webhook-token');
    expect((await readAppearance(bob.sessionCookie)).status).toBe(403);

    // 3. Verify existing webhook rejects guild mismatch (Birch webhook tested against Alder)
    const mismatchHookResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/webhooks/verify-existing`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          webhookUrl: 'https://discord.com/api/webhooks/777777777777777777/other-guild-token-secret',
        }),
      }),
      env,
    );
    expect(mismatchHookResp.status).toBe(403);

    const senderPath = `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/sender-profiles`;
    const saveSender = (payload: unknown) => handler.fetch(new Request(senderPath, {
      method: 'POST',
      headers: { Cookie: alice.sessionCookie, Origin: 'https://staging.example.workers.dev',
        'X-CSRF-Token': alice.csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }), env);
    const senderName = 'Fixture sender';
    const validSender = await saveSender({ name: senderName, defaultWebhookId: managedHookJson.webhook.id });
    expect(validSender.status).toBe(201);
    const { profile: { id: senderId } } = await validSender.json() as { profile: { id: string } };
    expect((await saveSender(null)).status).toBe(400);
    expect((await saveSender({ name: senderName, defaultWebhookId: {} })).status).toBe(400);
    expect((await saveSender({ id: senderId, name: 'Should not change', defaultWebhookId: 'fixture-missing' })).status).toBe(409);

    await db.prepare('INSERT OR IGNORE INTO guilds (id,name,created_at,updated_at) VALUES (?, ?, ?, ?)')
      .bind(BIRCH_ID, 'Fixture second server', new Date(nowMs).toISOString(), new Date(nowMs).toISOString()).run();
    await db.prepare(`INSERT INTO guild_webhooks (
      id, guild_id, channel_id, channel_name, discord_webhook_id, name,
      encrypted_token, created_by_user_id, created_at, updated_at
    ) SELECT 'fixture-foreign-hook', ?, channel_id, channel_name, discord_webhook_id, name,
      encrypted_token, created_by_user_id, created_at, updated_at FROM guild_webhooks WHERE guild_id = ? AND id = ?`)
      .bind(BIRCH_ID, ALDER_ID, managedHookJson.webhook.id).run();
    const foreign = await saveSender({ id: senderId, name: 'Should not change', defaultWebhookId: 'fixture-foreign-hook' });
    expect(foreign.status).toBe(409);
    expect(await foreign.json()).toMatchObject({ code: 'SENDER_PROFILE_NOT_SAVED' });
    expect(await db.prepare('SELECT name,default_webhook_id FROM sender_profiles WHERE guild_id = ? AND id = ?')
      .bind(ALDER_ID, senderId).first()).toEqual({ name: senderName, default_webhook_id: managedHookJson.webhook.id });
    expect((await saveSender({ id: senderId, name: senderName, defaultWebhookId: null })).status).toBe(201);


    // 4. Publish Classic template via managed webhook, edit in place, then verify Classic -> V2 in-place edit is blocked (409)
    const pubResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/embeds/publish`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          templateId: alderTemplate.id,
          revisionId: alderTemplate.publishedRevisionId,
          channelId: alderChannel,
          senderMode: 'managed_webhook',
          webhookId: managedHookJson.webhook.id,
        }),
      }),
      env,
    );
    expect(pubResp.status).toBe(200);
    expect(webhookPostCount).toBe(1);
    const pubJson = (await pubResp.json()) as { publication: { id: string } };

    // Publish revision v2 staying classic -> in-place edit works
    await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/embeds/templates/${alderTemplate.id}/publish-revision`,
        {
          method: 'POST',
          headers: {
            Cookie: alice.sessionCookie,
            Origin: 'https://staging.example.workers.dev',
            'X-CSRF-Token': alice.csrfToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            changeNote: 'Updated wording',
            messageMode: 'classic',
            draftPayload: {
              content: 'Updated message',
              embeds: [{ id: 'e1', title: 'Updated Title', description: 'Body', fields: [] }],
              linkButtons: [],
              attachments: [],
              componentsV2: [],
            },
          }),
        },
      ),
      env,
    );
    const editOkResp = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/embeds/publications/${pubJson.publication.id}`,
        {
          method: 'PATCH',
          headers: {
            Cookie: alice.sessionCookie,
            Origin: 'https://staging.example.workers.dev',
            'X-CSRF-Token': alice.csrfToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({}),
        },
      ),
      env,
    );
    expect(editOkResp.status).toBe(200);
    expect(webhookEditCount).toBe(1);

    // Editing with a revision in another message mode must fail.
    const publishV2Response = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/embeds/templates/${alderTemplate.id}/publish-revision`,
        {
          method: 'POST',
          headers: {
            Cookie: alice.sessionCookie,
            Origin: 'https://staging.example.workers.dev',
            'X-CSRF-Token': alice.csrfToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            changeNote: 'Switch to V2',
            messageMode: 'components_v2',
            draftPayload: {
              content: '',
              embeds: [],
              linkButtons: [],
              attachments: [],
              componentsV2: [{ id: 'v1', type: 'text_display', content: '**V2 Block**' }],
            },
          }),
        },
      ),
      env,
    );
    expect(publishV2Response.status).toBe(200);
    const { revision: v2Revision } = await publishV2Response.json() as { revision: { id: string } };
    const editMismatchResp = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/embeds/publications/${pubJson.publication.id}`,
        {
          method: 'PATCH',
          headers: {
            Cookie: alice.sessionCookie,
            Origin: 'https://staging.example.workers.dev',
            'X-CSRF-Token': alice.csrfToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ revisionId: v2Revision.id }),
        },
      ),
      env,
    );
    expect(editMismatchResp.status).toBe(409);

    // 5. Delete published message
    const delPubResp = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/embeds/publications/${pubJson.publication.id}`,
        {
          method: 'DELETE',
          headers: {
            Cookie: alice.sessionCookie,
            Origin: 'https://staging.example.workers.dev',
            'X-CSRF-Token': alice.csrfToken,
          },
        },
      ),
      env,
    );
    expect(delPubResp.status).toBe(200);

    // 6. Export strips guild IDs and secrets
    const exportResp = await handler.fetch(
      new Request(
        `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/embeds/templates/${alderTemplate.id}/export`,
        { headers: { Cookie: alice.sessionCookie } },
      ),
      env,
    );
    expect(exportResp.status).toBe(200);
    const exportText = await exportResp.text();
    expect(exportText).not.toContain(ALDER_ID);
    expect(exportText).not.toContain('super-secret-managed-webhook-token');

    // 7. Bot profile update calls PATCH /guilds/{id}/members/@me + read-back verification + blocks without Admin
    const tinyPngDataUri =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=';

    // Private Studio media must go through current server authorization, even
    // in a browser that could have loaded the same URL before switching account.
    const mediaBase = `https://staging.example.workers.dev/api/guilds/${ALDER_ID}/media`;
    const uploaded = await handler.fetch(new Request(mediaBase, {
      method: 'POST',
      headers: { Cookie: alice.sessionCookie, Origin: 'https://staging.example.workers.dev',
        'X-CSRF-Token': alice.csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Fixture media', kind: 'attachment', dataUri: tinyPngDataUri }),
    }), env);
    expect(uploaded.status, await uploaded.clone().text()).toBe(201);
    const media = await uploaded.json() as { asset: { id: string; publicUrl: string | null } };
    const privateUrl = mediaBase + '/' + encodeURIComponent(media.asset.id) + '/content';
    const privateMedia = (cookie?: string) => handler.fetch(new Request(privateUrl, { headers: cookie ? { Cookie: cookie } : {} }), env);
    const authorizedMedia = await privateMedia(alice.sessionCookie);
    expect(authorizedMedia.status).toBe(200);
    expect(authorizedMedia.headers.get('cache-control')).toBe('private, no-store');
    expect((await privateMedia()).status).toBe(401);
    expect((await privateMedia(bob.sessionCookie)).status).toBe(403);

    const botProfileOk = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/appearance`, {
        method: 'PATCH',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          botProfile: {
            nick: 'Alder Herald',
            bio: 'Automated guild announcer',
            avatarDataUri: tinyPngDataUri,
          },
        }),
      }),
      env,
    );
    expect(botProfileOk.status).toBe(200);
    const botProfileJson = (await botProfileOk.json()) as {
      botProfile: { nick: string | null; bio: string | null; verifiedAt: string | null; lastFieldOutcomes: Record<string, { status: string }> };
    };
    expect(botProfileJson.botProfile.nick).toBe('Alder Herald');
    expect(botProfileJson.botProfile.bio).toBe('Automated guild announcer');
    expect(botProfileJson.botProfile.verifiedAt).toBeTruthy();
    expect(botProfileJson.botProfile.lastFieldOutcomes.nick.status).toBe('updated');
    expect(botProfileJson.botProfile.lastFieldOutcomes.avatar.status).toBe('updated');

    // Birch also verifies its own existing webhook without cross-contamination
    const wsB = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/embeds`, {
        headers: { Cookie: bob.sessionCookie },
      }),
      env,
    );
    expect(wsB.status).toBe(200);
    const birchVerify = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/webhooks/verify-existing`, {
        method: 'POST',
        headers: {
          Cookie: bob.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': bob.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          webhookUrl: `https://discord.com/api/webhooks/777777777777777777/birch-token-secret`,
        }),
      }),
      env,
    );
    expect(birchVerify.status).toBe(201);
    expect(birchChannel).toContain('901');
  });

  it('fans out signed Twitch EventSub across two isolated guilds, handles deduplication & offline edits, verifies YouTube Atom vs >15m edit ignore, and blocks RSS SSRF', async () => {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const alice = await signInUser('code-user-a');
    const bob = await signInUser('code-user-b');
    const alderChannel = `${ALDER_ID.slice(0, 15)}901`;
    const birchChannel = `${BIRCH_ID.slice(0, 15)}901`;

    const wsA = (await (
      await handler.fetch(
        new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/embeds`, {
          headers: { Cookie: alice.sessionCookie },
        }),
        env,
      )
    ).json()) as { templates: Array<{ id: string; category: string }> };
    const wsB = (await (
      await handler.fetch(
        new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/embeds`, {
          headers: { Cookie: bob.sessionCookie },
        }),
        env,
      )
    ).json()) as { templates: Array<{ id: string; category: string }> };

    const alderTpl = wsA.templates.find((t) => t.category === 'creator_activity') ?? wsA.templates[0];
    const birchTpl = wsB.templates.find((t) => t.category === 'creator_activity') ?? wsB.templates[0];

    const birchRevision = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/embeds/templates/${birchTpl.id}/publish-revision`, {
        method: 'POST',
        headers: {
          Cookie: bob.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': bob.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          draftPayload: { content: '{{event.title}}', embeds: [], linkButtons: [], attachments: [], componentsV2: [] },
        }),
      }),
      env,
    );
    expect(birchRevision.status).toBe(200);

    // Birch verifies its own webhook for creator alerts
    const birchHook = (await (
      await handler.fetch(
        new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/webhooks/verify-existing`, {
          method: 'POST',
          headers: {
            Cookie: bob.sessionCookie,
            Origin: 'https://staging.example.workers.dev',
            'X-CSRF-Token': bob.csrfToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            webhookUrl: 'https://discord.com/api/webhooks/777777777777777777/birch-live-token',
          }),
        }),
        env,
      )
    ).json()) as { webhook: { id: string } };

    // Both Alder (Bot + offline edit) and Birch (Verified Webhook) follow Twitch "alderstreamer"
    const ruleAResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/social/rules`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          provider: 'twitch',
          sourceInput: 'alderstreamer',
          channelId: alderChannel,
          channelName: 'general',
          message: { layout: 'card', title: '{{author.name}} live', body: '{{event.title}}', linkLabel: 'Watch now', accentColor: '#52525b' },
          allowRoleMentions: [ALDER_ID.slice(0, 15) + '101'],
          senderMode: 'bot',
          eventTypes: ['live', 'offline'],
          offlineEditEnabled: true,
        }),
      }),
      env,
    );
    expect(ruleAResp.status).toBe(201);
    const ruleA = ((await ruleAResp.json()) as { rule: { id: string; templateId: string; message: { linkLabel: string } } }).rule;
    expect(ruleA.message.linkLabel).toBe('Watch now');
    expect(ruleA.templateId).toBe('alert_tpl_' + ruleA.id);

    const ruleBResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${BIRCH_ID}/social/rules`, {
        method: 'POST',
        headers: {
          Cookie: bob.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': bob.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          provider: 'twitch',
          sourceInput: 'https://twitch.tv/alderstreamer',
          channelId: birchChannel,
          channelName: 'general',
          templateId: birchTpl.id,
          senderMode: 'existing_webhook',
          webhookId: birchHook.webhook.id,
          cooldownSeconds: 0,
          offlineEditEnabled: false,
        }),
      }),
      env,
    );
    expect(ruleBResp.status).toBe(201);

    // Helper for Twitch EventSub HMAC signature
    async function signTwitch(msgId: string, msgTs: string, body: string, secret = env.TWITCH_EVENTSUB_SECRET!) {
      const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      );
      const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msgId + msgTs + body));
      return (
        'sha256=' +
        Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('')
      );
    }

    const nowTs = new Date(nowMs).toISOString();
    const onlineBody = JSON.stringify({
      subscription: { id: 'sub_1', type: 'stream.online', condition: { broadcaster_user_id: 'alderstreamer' } },
      event: {
        id: 'evt_stream_001',
        broadcaster_user_login: 'alderstreamer',
        broadcaster_user_name: 'AlderStreamer',
        title: 'Building Workers! @everyone',
        category_name: 'Science & Technology',
        started_at: nowTs,
      },
    });

    // Reject forged HMAC
    const forgedTwitch = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/webhooks/twitch', {
        method: 'POST',
        headers: {
          'Twitch-Eventsub-Message-Id': 'msg-1',
          'Twitch-Eventsub-Message-Timestamp': nowTs,
          'Twitch-Eventsub-Message-Signature': 'sha256=deadbeef',
          'Twitch-Eventsub-Message-Type': 'notification',
        },
        body: onlineBody,
      }),
      env,
    );
    expect(forgedTwitch.status).toBe(403);

    // Reject stale (>10m) replay
    const staleTs = new Date(nowMs - 15 * 60_000).toISOString();
    const staleTwitch = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/webhooks/twitch', {
        method: 'POST',
        headers: {
          'Twitch-Eventsub-Message-Id': 'msg-stale',
          'Twitch-Eventsub-Message-Timestamp': staleTs,
          'Twitch-Eventsub-Message-Signature': await signTwitch('msg-stale', staleTs, onlineBody),
          'Twitch-Eventsub-Message-Type': 'notification',
        },
        body: onlineBody,
      }),
      env,
    );
    expect(staleTwitch.status).toBe(403);

    // Valid Twitch stream.online -> fans out to BOTH Alder (Bot) and Birch (Webhook) with escaped @everyone!
    const validSig = await signTwitch('msg-online-1', nowTs, onlineBody);
    const liveResp1 = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/webhooks/twitch', {
        method: 'POST',
        headers: {
          'Twitch-Eventsub-Message-Id': 'msg-online-1',
          'Twitch-Eventsub-Message-Timestamp': nowTs,
          'Twitch-Eventsub-Message-Signature': validSig,
          'Twitch-Eventsub-Message-Type': 'notification',
        },
        body: onlineBody,
      }),
      env,
    );
    expect(liveResp1.status).toBe(204);
    expect(channelMessagePostCount).toBe(1);
    const birchDelivery = await db.prepare(
      'SELECT status, error_message FROM social_alert_deliveries WHERE guild_id = ?',
    ).bind(BIRCH_ID).first();
    expect(webhookPostCount, JSON.stringify(birchDelivery)).toBe(1);
    expect(JSON.stringify(lastPostedChannelMessageBody)).not.toContain('@everyone');
    expect(lastPostedChannelMessageBody).toMatchObject({ flags: 32768, allowed_mentions: { parse: [], roles: [ALDER_ID.slice(0, 15) + '101'] } });
    expect((lastPostedChannelMessageBody?.components as Array<Record<string, unknown>>)[0]).toEqual({ type: 10, content: '<@&' + ALDER_ID.slice(0, 15) + '101>' });
    expect((lastPostedChannelMessageBody?.components as Array<Record<string, unknown>>)[1].type).toBe(17);
    expect(JSON.stringify(lastPostedWebhookBody)).not.toContain('@everyone');

    // Replay same EventSub message -> deduplicated (0 extra Discord posts!)
    const liveRespDup = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/webhooks/twitch', {
        method: 'POST',
        headers: {
          'Twitch-Eventsub-Message-Id': 'msg-online-1',
          'Twitch-Eventsub-Message-Timestamp': nowTs,
          'Twitch-Eventsub-Message-Signature': validSig,
          'Twitch-Eventsub-Message-Type': 'notification',
        },
        body: onlineBody,
      }),
      env,
    );
    expect(liveRespDup.status).toBe(204);
    expect(channelMessagePostCount).toBe(1);
    expect(webhookPostCount).toBe(1);

    // stream.offline -> edits Alder's live bot message in place!
    const offlineBody = JSON.stringify({
      subscription: { id: 'sub_1', type: 'stream.offline', condition: { broadcaster_user_id: 'alderstreamer' } },
      event: {
        broadcaster_user_login: 'alderstreamer',
        broadcaster_user_name: 'AlderStreamer',
      },
    });
    await handler.fetch(
      new Request('https://staging.example.workers.dev/api/webhooks/twitch', {
        method: 'POST',
        headers: {
          'Twitch-Eventsub-Message-Id': 'msg-offline-1',
          'Twitch-Eventsub-Message-Timestamp': nowTs,
          'Twitch-Eventsub-Message-Signature': await signTwitch('msg-offline-1', nowTs, offlineBody),
          'Twitch-Eventsub-Message-Type': 'notification',
        },
        body: offlineBody,
      }),
      env,
    );
    expect(channelMessageEditCount).toBe(1);

    // Pause Alder rule -> next stream does NOT post to Alder, ONLY to Birch!
    await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/social/rules/${ruleA.id}`, {
        method: 'PATCH',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ enabled: false }),
      }),
      env,
    );
    const secondOnlineBody = JSON.stringify({
      subscription: { id: 'sub_1', type: 'stream.online', condition: { broadcaster_user_id: 'alderstreamer' } },
      event: {
        id: 'evt_stream_002',
        broadcaster_user_login: 'alderstreamer',
        broadcaster_user_name: 'AlderStreamer',
        title: 'Stream #2',
        category_name: 'Coding',
        started_at: nowTs,
      },
    });
    await handler.fetch(
      new Request('https://staging.example.workers.dev/api/webhooks/twitch', {
        method: 'POST',
        headers: {
          'Twitch-Eventsub-Message-Id': 'msg-online-2',
          'Twitch-Eventsub-Message-Timestamp': nowTs,
          'Twitch-Eventsub-Message-Signature': await signTwitch('msg-online-2', nowTs, secondOnlineBody),
          'Twitch-Eventsub-Message-Type': 'notification',
        },
        body: secondOnlineBody,
      }),
      env,
    );
    expect(channelMessagePostCount).toBe(1); // Alder paused
    expect(webhookPostCount).toBe(2); // Birch active

    // RSS SSRF blocks private/metadata IPs cleanly while safe HTTPS RSS feed polls & posts
    const ssrfRss = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/social/rules`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          provider: 'rss',
          sourceInput: 'http://169.254.169.254/latest/meta-data',
          channelId: alderChannel,
          templateId: alderTpl.id,
          senderMode: 'bot',
        }),
      }),
      env,
    );
    expect(ssrfRss.status).toBe(400);

    const safeRssResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/social/rules`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          provider: 'rss',
          sourceInput: 'https://feeds.example.org/alder.xml',
          channelId: alderChannel,
          templateId: alderTpl.id,
          senderMode: 'bot',
        }),
      }),
      env,
    );
    expect(safeRssResp.status).toBe(201);
    const rssRule = ((await safeRssResp.json()) as { rule: { id: string } }).rule;
    const rssCheckResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/social/rules/${rssRule.id}/check`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
        },
      }),
      env,
    );
    expect(rssCheckResp.status).toBe(200);
    expect(channelMessagePostCount).toBe(2);

    // YouTube Hub verification + upload vs >15m metadata edit ignore
    const ytRuleResp = await handler.fetch(
      new Request(`https://staging.example.workers.dev/api/guilds/${ALDER_ID}/social/rules`, {
        method: 'POST',
        headers: {
          Cookie: alice.sessionCookie,
          Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          provider: 'youtube',
          sourceInput: 'youtube.com/@AlderCreator/videos',
          channelId: alderChannel,
          senderMode: 'bot',
        }),
      }),
      env,
    );
    expect(ytRuleResp.status).toBe(201);
    const ytCreated = await ytRuleResp.json() as { rule: { id: string } };
    expect(ytCreated).toMatchObject({ rule: { source: { externalId: 'UC1234567890abcdefghijkl', displayName: 'Alder Creator' } } });
    const movedChannel = ALDER_ID.slice(0, 15) + '902';
    const moveResponse = await handler.fetch(new Request(
      'https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/social/rules/' + ytCreated.rule.id,
      {
        method: 'PATCH', headers: { Cookie: alice.sessionCookie, Origin: 'https://staging.example.workers.dev',
          'X-CSRF-Token': alice.csrfToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId: movedChannel, channelName: 'secret-staff-lounge',
          allowRoleMentions: [ALDER_ID.slice(0, 15) + '101'] }),
      },
    ), env);
    const moved = await moveResponse.json();
    expect(moveResponse.status, JSON.stringify(moved)).toBe(200);
    expect(moved).toMatchObject({ rule: { id: ytCreated.rule.id, channelId: movedChannel } });
    const ytChallengeResp = await handler.fetch(
      new Request(
        'https://staging.example.workers.dev/api/webhooks/youtube?hub.mode=subscribe&hub.topic=https%3A%2F%2Fwww.youtube.com%2Fxml%2Ffeeds%2Fvideos.xml%3Fchannel_id%3DUC1234567890abcdefghijkl&hub.challenge=yt_ok_challenge',
      ),
      env,
    );
    expect(ytChallengeResp.status).toBe(200);
    expect(await ytChallengeResp.text()).toBe('yt_ok_challenge');

    async function signYt(body: string) {
      const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(env.YOUTUBE_PUBSUB_SECRET!),
        { name: 'HMAC', hash: 'SHA-1' },
        false,
        ['sign'],
      );
      const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
      return (
        'sha1=' + Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('')
      );
    }

    const oldEditAtom = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <yt:videoId>vid_old_edit</yt:videoId>
          <yt:channelId>UC1234567890abcdefghijkl</yt:channelId>
          <title>Old Video Metadata Tweak</title>
          <link rel="alternate" href="https://www.youtube.com/watch?v=vid_old_edit"/>
          <author><name>Alder Creator</name></author>
          <published>2026-12-01T00:00:00Z</published>
          <updated>2026-12-05T10:00:00Z</updated>
        </entry>
      </feed>`;
    await handler.fetch(
      new Request('https://staging.example.workers.dev/api/webhooks/youtube', {
        method: 'POST',
        headers: { 'X-Hub-Signature': await signYt(oldEditAtom) },
        body: oldEditAtom,
      }),
      env,
    );
    expect(channelMessagePostCount).toBe(2); // Ignored >15m metadata edit!

    const freshUploadAtom = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <yt:videoId>vid_fresh_1</yt:videoId>
          <yt:channelId>UC1234567890abcdefghijkl</yt:channelId>
          <title>Brand New Upload</title>
          <link rel="alternate" href="https://www.youtube.com/watch?v=vid_fresh_1"/>
          <author><name>Alder Creator</name></author>
          <published>2026-12-05T10:00:00Z</published>
          <updated>2026-12-05T10:02:00Z</updated>
        </entry>
      </feed>`;
    const unsignedYoutube = await handler.fetch(
      new Request('https://staging.example.workers.dev/api/webhooks/youtube', {
        method: 'POST', body: freshUploadAtom,
      }),
      env,
    );
    expect(unsignedYoutube.status).toBe(403);
    await handler.fetch(
      new Request('https://staging.example.workers.dev/api/webhooks/youtube', {
        method: 'POST',
        headers: { 'X-Hub-Signature': await signYt(freshUploadAtom) },
        body: freshUploadAtom,
      }),
      env,
    );
    expect(channelMessagePostCount).toBe(3); // Fresh upload delivered!
    expect(await db.prepare('SELECT channel_id FROM embed_publications WHERE guild_id = ? ORDER BY rowid DESC LIMIT 1').bind(ALDER_ID).first()).toMatchObject({ channel_id: movedChannel });
    const testResp = await handler.fetch(new Request(
      'https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/social/rules/' + ytCreated.rule.id + '/test',
      { method: 'POST', headers: { Cookie: alice.sessionCookie, Origin: 'https://staging.example.workers.dev',
        'X-CSRF-Token': alice.csrfToken } },
    ), env);
    expect(testResp.status).toBe(200);
    expect(lastPostedChannelMessageBody).toMatchObject({ allowed_mentions: { parse: [], roles: [] } });
    expect(JSON.stringify(lastPostedChannelMessageBody)).not.toContain('<@&');
    const uploadsPath = 'https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/social/rules/' + ytCreated.rule.id + '/uploads';
    const listing = await handler.fetch(new Request(uploadsPath, { headers: { Cookie: alice.sessionCookie } }), env);
    expect(await listing.json()).toMatchObject({ channelId: movedChannel, videos: [{ id: 'pastClip001', title: 'Recorded channel upload', alreadyPosted: false }] });
    const sendPast = (mode: 'test' | 'post', videoId = 'pastClip001', expectedChannelId = movedChannel, extra: { resendId?: string; replacePrevious?: boolean; pingRoles?: boolean } = {}) => handler.fetch(new Request(uploadsPath, {
      method: 'POST', headers: { Cookie: alice.sessionCookie, Origin: 'https://staging.example.workers.dev',
        'X-CSRF-Token': alice.csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, videoId, expectedChannelId, pingRoles: mode === 'test', ...extra }),
    }), env);
    expect((await sendPast('test', 'otherClip01')).status).toBe(404);
    expect((await sendPast('post', 'pastClip001', alderChannel)).status).toBe(409);
    const beforePast = channelMessagePostCount;
    expect((await sendPast('post', 'pastClip001', movedChannel, { resendId: crypto.randomUUID() })).status).toBe(409);
    const firstTest = await sendPast('test');
    expect(firstTest.status).toBe(200);
    const testDelivery = (await firstTest.json() as YouTubeUploadSendResult).deliveries.find((item) => item.isTest && item.eventTitle === 'Recorded channel upload')!;
    expect(JSON.stringify(lastPostedChannelMessageBody)).toContain('Recorded channel upload');
    expect(lastPostedChannelMessageBody).toMatchObject({ components: [{ type: 17, components: expect.arrayContaining([{ type: 12, items: [{ media: { url: 'https://i.ytimg.com/vi/pastClip001/maxresdefault.jpg' }, spoiler: false }] }]) }] });
    expect(lastPostedChannelMessageBody).toMatchObject({ allowed_mentions: { roles: [] } });
    const firstPast = await sendPast('post', 'pastClip001', movedChannel, { pingRoles: true });
    expect(firstPast.status, await firstPast.clone().text()).toBe(200);
    expect(JSON.stringify(lastPostedChannelMessageBody)).toContain('https://i.ytimg.com/vi/pastClip001/maxresdefault.jpg');
    expect(JSON.stringify(lastPostedChannelMessageBody)).not.toContain('YouTube thumbnail:');
    expect(lastPostedChannelMessageBody).toMatchObject({ allowed_mentions: { roles: [ALDER_ID.slice(0, 15) + '101'] } });
    const repeatPast = await sendPast('post');
    expect(await repeatPast.json()).toMatchObject({ ok: true, alreadyPosted: true });
    expect(channelMessagePostCount).toBe(beforePast + 2);

    const firstPostDelivery = (await firstPast.json() as YouTubeUploadSendResult).deliveries.find((item) => !item.isTest && item.eventTitle === 'Recorded channel upload')!;

    expect(firstPostDelivery.canEdit).toBe(true);
    const editPath = 'https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/social/deliveries/' + firstPostDelivery.id + '/message';
    const requestOldAlert = (url = editPath) => handler.fetch(new Request(url, { headers: { Cookie: alice.sessionCookie } }), env);
    const original = await requestOldAlert();
    expect(original.status, await original.clone().text()).toBe(200);
    const originalAlert = await original.json() as {
      message: import('../shared/types').SocialAlertMessage; previewVariables: Record<string, string>; discordMessageUrl?: string;
    };
    expect(originalAlert.discordMessageUrl).toBe(`https://discord.com/channels/${ALDER_ID}/${movedChannel}/${firstPostDelivery.discordMessageId}`);
    expect(channelMessagePostCount).toBe(beforePast + 2);
    expect(originalAlert.previewVariables).toMatchObject({
      'event.title': 'Recorded channel upload',
      'media.thumbnail_url': 'https://i.ytimg.com/vi/pastClip001/maxresdefault.jpg',
    });
    const proposed = { ...originalAlert.message, title: '', body: 'Updated once: {{event.title}}', introText: 'A correction' };
    const patchOldAlert = (csrf?: string) => handler.fetch(new Request(editPath, {
      method: 'PATCH', headers: { Cookie: alice.sessionCookie, Origin: 'https://staging.example.workers.dev',
        'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
      body: JSON.stringify({ message: proposed }),
    }), env);
    expect((await requestOldAlert(editPath.replace(ALDER_ID, BIRCH_ID))).status).toBe(403);
    expect((await patchOldAlert()).status).toBe(403);
    const beforeHistoricalEditCount = channelMessageEditCount;
    const editedAlert = await patchOldAlert(alice.csrfToken);
    expect(editedAlert.status, await editedAlert.clone().text()).toBe(200);
    expect(channelMessageEditCount).toBe(beforeHistoricalEditCount + 1);
    expect(channelMessagePostCount).toBe(beforePast + 2);
    expect(lastChannelMessageEdit).toMatchObject({
      channel: movedChannel,
      id: firstPostDelivery.discordMessageId,
      payload: {
        allowed_mentions: { parse: [], roles: [] },
        components: [
          { type: 10, content: 'A correction' },
          { type: 10, content: '<@&' + ALDER_ID.slice(0, 15) + '101>' },
          expect.objectContaining({ type: 17, components: expect.arrayContaining([
            expect.objectContaining({ type: 10, content: 'Updated once: Recorded channel upload' }),
            expect.objectContaining({ type: 12 }),
          ]) }),
        ],
      },
    });
    expect(await (await requestOldAlert()).json()).toMatchObject({ message: proposed });
    const originalRule = await handler.fetch(new Request('https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/social', {
      headers: { Cookie: alice.sessionCookie },
    }), env);
    expect((await originalRule.json() as Pick<YouTubeUploadSendResult,'rules'>).rules.find((item) => item.id === ytCreated.rule.id)?.message?.title)
      .toBe(originalAlert.message.title);
    const resendId = crypto.randomUUID();
    const resendOptions = { resendId, replacePrevious: true };
    channelMessageStatusOverride = 400;
    expect((await sendPast('post', 'pastClip001', movedChannel, resendOptions)).status).toBe(409);
    expect(deletedChannelMessages).toEqual([]); // Keep the old post if the new one fails.
    channelMessageStatusOverride = null;
    const resendResponse = await sendPast('post', 'pastClip001', movedChannel, resendOptions);
    expect(resendResponse.status, await resendResponse.clone().text()).toBe(200);
    const resend = await resendResponse.json() as YouTubeUploadSendResult;
    expect(resend).toMatchObject({ ok: true, alreadyPosted: false, cleanupNotice: 'Previous message removed.' });
    expect(resend.deliveries).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: firstPostDelivery.id, messageRemoved: true }),
      expect.objectContaining({ id: testDelivery.id, isTest: true, messageRemoved: false }),
    ]));
    expect(deletedChannelMessages).toEqual([firstPostDelivery.discordMessageId]);
    const afterResend = channelMessagePostCount;
    expect(await (await sendPast('post', 'pastClip001', movedChannel, resendOptions)).json()).toMatchObject({ alreadyPosted: true });
    expect(await (await sendPast('post')).json()).toMatchObject({ alreadyPosted: true });
    expect(channelMessagePostCount).toBe(afterResend);
    expect(deletedChannelMessages).toEqual([firstPostDelivery.discordMessageId]);
    expect(await (await handler.fetch(new Request(uploadsPath, { headers: { Cookie: alice.sessionCookie } }), env)).json())
      .toMatchObject({ videos: [{ alreadyPosted: true }] });

    const replaceTest = await sendPast('test', 'pastClip001', movedChannel, { replacePrevious: true });
    expect(replaceTest.status).toBe(200);
    const newTest = await replaceTest.json() as YouTubeUploadSendResult;
    expect(newTest).toMatchObject({ cleanupNotice: 'Previous message removed.' });
    expect(deletedChannelMessages).toEqual([firstPostDelivery.discordMessageId, testDelivery.discordMessageId]);
    const newTestDelivery = newTest.deliveries.find((item) =>
      item.isTest && item.eventTitle === 'Recorded channel upload' && !item.messageRemoved)!;
    const deletePath = 'https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/social/deliveries/' + newTestDelivery.id + '/message';
    const deleteTest = (csrf?: string) => handler.fetch(new Request(deletePath, {
      method: 'DELETE', headers: { Cookie: alice.sessionCookie, Origin: 'https://staging.example.workers.dev',
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
    }), env);
    expect((await deleteTest()).status).toBe(403);
    discordGuildsStatus = 401;
    expect((await deleteTest(alice.csrfToken)).status).toBe(401);
    expect(deletedChannelMessages).not.toContain(newTestDelivery.discordMessageId);
    discordGuildsStatus = 503;
    channelMessageDeleteErrorCode = 10008; // A moderator already deleted it in Discord.
    const removed = await deleteTest(alice.csrfToken);
    expect(removed.status, await removed.clone().text()).toBe(200);
    discordGuildsStatus = 200;
    channelMessageDeleteErrorCode = null;
    expect((await removed.json() as Pick<YouTubeUploadSendResult, 'deliveries'>).deliveries).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: newTestDelivery.id, messageRemoved: true }),
    ]));
    expect((await deleteTest(alice.csrfToken)).status).toBe(200);
    expect(deletedChannelMessages).toEqual([firstPostDelivery.discordMessageId, testDelivery.discordMessageId, newTestDelivery.discordMessageId]);

    // A post remains live even after the original was deleted and replaced.
    const secondCopy = await sendPast('post', 'pastClip001', movedChannel, { resendId: crypto.randomUUID() });
    expect(secondCopy.status).toBe(200);
    const secondCopyBody = await secondCopy.json() as YouTubeUploadSendResult;
    const newestPost = secondCopyBody.deliveries.find((item) => !item.isTest && item.status === 'sent' && item.eventTitle === 'Recorded channel upload' && !item.messageRemoved)!;
    expect(secondCopyBody.rules.find((item) => item.id === ytCreated.rule.id)?.source.avatarUrl)
      .toBe('https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s96-c-k-c0x00ffffff-no-rj');

    // Previously saved rules may only have the old video cover cached.
    await db.prepare("UPDATE social_sources SET metadata_json = json_object('latestPreviewImageUrl', ?) WHERE provider = 'youtube'")
      .bind('https://i.ytimg.com/vi/pastClip001/hqdefault.jpg').run();
    const workspace = await handler.fetch(new Request('https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/social', {
      headers: { Cookie: alice.sessionCookie },
    }), env);
    expect(workspace.status).toBe(200);
    const workspaceData = await workspace.json() as Pick<YouTubeUploadSendResult, 'rules'>;
    expect(workspaceData.rules.find((item) => item.id === ytCreated.rule.id)?.source.avatarUrl)
      .toBe('https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s96-c-k-c0x00ffffff-no-rj');
    const historyPath = 'https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/social/deliveries';
    const history = (page: number, includeRemoved = false) => handler.fetch(new Request(
      historyPath + '?provider=youtube&page=' + page + (includeRemoved ? '&includeRemoved=1' : ''), { headers: { Cookie: alice.sessionCookie } },
    ), env);
    const pageOne = await (await history(1, true)).json() as SocialDeliveryPage;
    const pageTwo = await (await history(2, true)).json() as SocialDeliveryPage;
    expect(pageOne).toMatchObject({ page: 1, pageSize: 5 });
    expect(pageOne.deliveries).toHaveLength(5);
    expect(pageTwo.page).toBe(2);
    expect(pageTwo.deliveries.length).toBeGreaterThan(0);
    expect(pageTwo.deliveries.some((item) => pageOne.deliveries.some((other) => other.id === item.id))).toBe(false);

    const bulk = (ids: string[], csrf?: string) => handler.fetch(new Request(historyPath, {
      method: 'POST',
      headers: { Cookie: alice.sessionCookie, Origin: 'https://staging.example.workers.dev', 'Content-Type': 'application/json',
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
      body: JSON.stringify({ ids }),
    }), env);
    expect((await bulk([newestPost.id])).status).toBe(403);
    const partial = await bulk([newestPost.id, firstPostDelivery.id, 'sdel_unknown'], alice.csrfToken);
    expect(await partial.json()).toMatchObject({ removedIds: [newestPost.id, firstPostDelivery.id], failed: [{ id: 'sdel_unknown' }] });
    expect(await (await handler.fetch(new Request(uploadsPath, { headers: { Cookie: alice.sessionCookie } }), env)).json())
      .toMatchObject({ videos: [{ alreadyPosted: true }] });

    const olderCopy = resend.deliveries.find((item) => !item.isTest && item.eventTitle === 'Recorded channel upload' && item.status === 'sent' && !item.messageRemoved)!;
    channelMessageDeleteErrorCode = 10003;
    expect(await (await bulk([olderCopy.id], alice.csrfToken)).json()).toMatchObject({ removedIds: [], failed: [{ id: olderCopy.id }] });
    expect(await (await history(1)).json()).toMatchObject({ deliveries: expect.arrayContaining([
      expect.objectContaining({ id: olderCopy.id, messageRemoved: false }),
    ]) });
    discordGuildsStatus = 503;
    channelMessageDeleteErrorCode = 10008;
    expect(await (await bulk([olderCopy.id], alice.csrfToken)).json()).toMatchObject({ removedIds: [olderCopy.id], failed: [] });
    const recoveredHistory = await history(1);
    expect(recoveredHistory.status, await recoveredHistory.clone().text()).toBe(200);
    expect((await recoveredHistory.json() as SocialDeliveryPage).deliveries.some((item) => item.id === olderCopy.id)).toBe(false);
    discordGuildsStatus = 200;
    channelMessageDeleteErrorCode = null;
    expect(await (await handler.fetch(new Request(uploadsPath, { headers: { Cookie: alice.sessionCookie } }), env)).json())
      .toMatchObject({ videos: [{ alreadyPosted: false }] });
    const cleaned = await (await history(1)).json() as SocialDeliveryPage;
    expect(cleaned.deliveries.every((item) => !item.messageRemoved)).toBe(true);

    // The canonical automatic dedupe record survives removal. A fresh manual post uses a new receipt.
    const beforeFresh = channelMessagePostCount;
    const duplicateAtom = freshUploadAtom.replaceAll('vid_fresh_1', 'pastClip001');
    await handler.fetch(new Request('https://staging.example.workers.dev/api/webhooks/youtube', {
      method: 'POST', headers: { 'X-Hub-Signature': await signYt(duplicateAtom) }, body: duplicateAtom,
    }), env);
    expect(channelMessagePostCount).toBe(beforeFresh);
    const fresh = await sendPast('post');
    expect(fresh.status, await fresh.clone().text()).toBe(200);
    expect(await fresh.json()).toMatchObject({ ok: true, alreadyPosted: false });
    expect(await (await sendPast('post')).json()).toMatchObject({ ok: true, alreadyPosted: true });
    expect(channelMessagePostCount).toBe(beforeFresh + 1);

    const webhookHeaders = { Cookie: alice.sessionCookie, Origin: 'https://staging.example.workers.dev',
      'X-CSRF-Token': alice.csrfToken, 'Content-Type': 'application/json' };
    const hook = await handler.fetch(new Request('https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/webhooks/managed', {
      method: 'POST', headers: webhookHeaders, body: JSON.stringify({ channelId: alderChannel, name: 'Managed Alert Relay' }),
    }), env);
    expect(hook.status, await hook.clone().text()).toBe(201);
    const { webhook } = await hook.json() as { webhook: { id: string } };
    const rulePath = 'https://staging.example.workers.dev/api/guilds/' + ALDER_ID + '/social/rules/' + ytCreated.rule.id;
    const updateBranding = (body: Record<string, unknown>) => handler.fetch(new Request(rulePath, {
      method: 'PATCH', headers: webhookHeaders, body: JSON.stringify(body),
    }), env);
    const message = { layout: 'card', introText: 'New: {{event.title}}', title: 'From {{author.name}}',
      body: '**{{event.title}}**', linkLabel: 'Watch', accentColor: '#52525b' };
    const youtubeSender = await updateBranding({ channelId: alderChannel, senderMode: 'managed_webhook',
      webhookId: webhook.id, youtubeSenderName: 'provider', message });
    expect(youtubeSender.status, await youtubeSender.clone().text()).toBe(200);
    expect(await youtubeSender.json()).toMatchObject({ rule: { youtubeSenderName: 'provider', message } });
    const brandedPost = await sendPast('post', 'pastClip001', alderChannel, { resendId: crypto.randomUUID(), pingRoles: true });
    expect(brandedPost.status, await brandedPost.clone().text()).toBe(200);
    const roleId = ALDER_ID.slice(0, 15) + '101';
    const avatarUrl = 'https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s96-c-k-c0x00ffffff-no-rj';
    expect(lastPostedWebhookBody).toMatchObject({
      username: 'YouTube', avatar_url: avatarUrl, allowed_mentions: { roles: [roleId] },
      components: [{ type: 10, content: 'New: Recorded channel upload' }, { type: 10, content: '<@&' + roleId + '>' }, { type: 17 }],
    });
    expect((await updateBranding({ youtubeSenderName: 'channel' })).status).toBe(200);
    const brandedTest = await sendPast('test', 'pastClip001', alderChannel);
    expect(brandedTest.status, await brandedTest.clone().text()).toBe(200);
    expect(lastPostedWebhookBody).toMatchObject({
      username: 'Alder Creator', avatar_url: avatarUrl, allowed_mentions: { roles: [] },
      components: [{ type: 10, content: 'New: Recorded channel upload' }, { type: 17 }],
    });
    const branded = await brandedPost.json() as YouTubeUploadSendResult;
    const sentWebhook = branded.deliveries.find((item) => !item.isTest && item.eventTitle === 'Recorded channel upload' && !item.messageRemoved)!;
    const webhookEditPath = historyPath + '/' + sentWebhook.id + '/message';
    const editsBefore = webhookEditCount;
    const postsBefore = webhookPostCount;
    const webhookEdited = await handler.fetch(new Request(webhookEditPath, {
      method: 'PATCH', headers: webhookHeaders, body: JSON.stringify({ message: { ...message, introText: 'Updated: {{event.title}}' } }),
    }), env);
    expect(webhookEdited.status, await webhookEdited.clone().text()).toBe(200);
    expect(webhookEditCount).toBe(editsBefore + 1);
    expect(webhookPostCount).toBe(postsBefore);
    const refreshWithoutCsrf = await handler.fetch(new Request(webhookEditPath, {
      method: 'POST', headers: { Cookie: alice.sessionCookie, Origin: 'https://staging.example.workers.dev' },
    }), env);
    expect(refreshWithoutCsrf.status).toBe(403);
    const refreshed = await handler.fetch(new Request(webhookEditPath, { method: 'POST', headers: webhookHeaders }), env);
    expect(refreshed.status, await refreshed.clone().text()).toBe(200);
    const refreshResult = await refreshed.json() as { updatedAt: string };
    expect(refreshResult).toMatchObject({ message: { introText: 'Updated: {{event.title}}' }, updatedAt: expect.any(String) });
    expect(await (await history(1)).json()).toMatchObject({ deliveries: expect.arrayContaining([
      expect.objectContaining({ id: sentWebhook.id, status: 'edited', updatedAt: refreshResult.updatedAt }),
    ]) });
    expect(webhookEditCount).toBe(editsBefore + 2);
    expect(webhookPostCount).toBe(postsBefore);
    expect(await (await bulk([sentWebhook.id], alice.csrfToken)).json()).toMatchObject({ removedIds: [sentWebhook.id], failed: [] });
  }, 95000);
});
