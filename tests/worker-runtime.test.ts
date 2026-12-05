import fs from 'node:fs';
import path from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorkerHandler } from '../worker/index';
import type { Env } from '../worker/types';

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
      return new Response(
        JSON.stringify({
          roles: [`${guildId.slice(0, 15)}102`],
          permissions: String((1n << 10n) | (1n << 16n) | (1n << 28n)),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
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

    const viewerMemberMatch = url.match(
      /^https:\/\/discord\.com\/api\/v10\/guilds\/(\d+)\/members\/(\d+)$/,
    );
    if (viewerMemberMatch) {
      const guildId = viewerMemberMatch[1];
      return new Response(
        JSON.stringify({
          user: { id: viewerMemberMatch[2] },
          roles: [`${guildId.slice(0, 15)}101`], // Event Crew only
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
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
    };
  });

  afterAll(async () => {
    await mf.dispose();
  });

  beforeEach(async () => {
    nowMs = Date.now();
    discordGuildsStatus = 200;
    botGuildStatusOverride = null;
    botChannelsStatusOverride = null;
    botHasAdmin = true;
    botRolePosition = 2;
    botGuildFetchCount = 0;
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

    await db.prepare('DELETE FROM guild_audit_events').run();
    await db.prepare('DELETE FROM guild_settings').run();
    await db.prepare('DELETE FROM guilds').run();
    await db.prepare('DELETE FROM sessions').run();
    await db.prepare('DELETE FROM oauth_states').run();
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
});
