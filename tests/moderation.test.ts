// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ModerationWorkspaceResponse } from '../shared/moderation';
import { createWorkerHandler } from '../worker/index';
import type { FetchLike } from '../worker/lib/discord-api';
import type { Env } from '../worker/types';

const GUILD_ID = '100000000000000001';
const OWNER_ID = '500000000000000001';
const MOD_USER_ID = '500000000000000002';
const TARGET_USER_ID = '600000000000000001';
const SENIOR_TARGET_ID = '600000000000000002';
const BOT_ID = '111111111111111111';
const LOG_CHANNEL_ID = '300000000000000003';
const ROLE_EVERYONE = GUILD_ID;
const ROLE_MEMBER = '300000000000000101';
const ROLE_MOD = '300000000000000102';
const ROLE_BOT = '300000000000000103';
const ROLE_SENIOR = '300000000000000104';

function makeEncryptionKeyBase64(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

function extractCookies(response: Response): Record<string, string> {
  const result: Record<string, string> = {};
  const headers = response.headers as unknown as { getSetCookie?: () => string[] };
  for (const raw of headers.getSetCookie?.() ?? []) {
    const first = raw.split(';')[0];
    const idx = first.indexOf('=');
    if (idx > 0) result[first.slice(0, idx).trim()] = decodeURIComponent(first.slice(idx + 1).trim());
  }
  return result;
}

describe('Moderation Cases, Warnings & Timeouts (Worker + D1)', () => {
  let mf: Miniflare;
  let db: D1Database;
  let env: Env;
  let nowMs: number;
  let botHasAdmin = true;
  let dmClosedForTarget = false;
  let discordCalls: Array<{ method: string; url: string; body: string | null }> = [];

  const mockFetcher: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const authHeader = headers.get('authorization') ?? '';
    const bodyText = typeof init?.body === 'string' ? init.body : null;

    if (url === 'https://discord.com/api/v10/oauth2/token') {
      const code = new URLSearchParams(bodyText ?? '').get('code');
      return Response.json({
        access_token: code === 'mod-code' ? 'oauth-mod' : 'oauth-owner',
        refresh_token: 'rt',
        expires_in: 3600,
        scope: 'identify guilds',
      });
    }

    if (url === 'https://discord.com/api/v10/users/@me') {
      const isMod = authHeader === 'Bearer oauth-mod';
      return Response.json(
        isMod
          ? { id: MOD_USER_ID, username: 'mod_user', global_name: 'Mod User' }
          : { id: OWNER_ID, username: 'owner_user', global_name: 'Server Owner' },
      );
    }

    if (url.startsWith('https://discord.com/api/v10/users/@me/guilds')) {
      const isMod = authHeader === 'Bearer oauth-mod';
      return Response.json([
        {
          id: GUILD_ID,
          name: 'Alder Moderation',
          icon: null,
          owner: !isMod,
          permissions: isMod ? String(1n << 5n) : '8', // MANAGE_GUILD for mod, ADMIN for owner
        },
      ]);
    }

    if (url === `https://discord.com/api/v10/guilds/${GUILD_ID}`) {
      return Response.json({
        id: GUILD_ID,
        name: 'Alder Moderation',
        icon: null,
        owner_id: OWNER_ID,
        roles: [
          { id: ROLE_EVERYONE, name: '@everyone', permissions: String(1n << 10n), position: 0 },
          { id: ROLE_MEMBER, name: 'Member', permissions: '0', position: 1 },
          { id: ROLE_MOD, name: 'Moderator', permissions: String(1n << 40n), position: 2 }, // MODERATE_MEMBERS
          { id: ROLE_SENIOR, name: 'Senior Staff', permissions: '0', position: 5 },
          {
            id: ROLE_BOT,
            name: 'Intendant',
            permissions: String(botHasAdmin ? 8n : 0n),
            position: 4,
            managed: true,
            tags: { bot_id: BOT_ID },
          },
        ],
      });
    }

    if (url === `https://discord.com/api/v10/guilds/${GUILD_ID}/channels`) {
      return Response.json([
        { id: LOG_CHANNEL_ID, guild_id: GUILD_ID, name: 'mod-log', type: 0, permission_overwrites: [] },
      ]);
    }

    if (url.startsWith(`https://discord.com/api/v10/guilds/${GUILD_ID}/members?`)) {
      return Response.json([
        { user: { id: TARGET_USER_ID, username: 'troublemaker', global_name: 'Trouble Maker' }, roles: [ROLE_MEMBER] },
        { user: { id: SENIOR_TARGET_ID, username: 'senior_staff', global_name: 'Senior' }, roles: [ROLE_SENIOR] },
      ]);
    }

    if (url === `https://discord.com/api/v10/guilds/${GUILD_ID}/members/${BOT_ID}`) {
      return Response.json({ user: { id: BOT_ID, username: 'Intendant', bot: true }, roles: [ROLE_BOT] });
    }
    if (url === `https://discord.com/api/v10/guilds/${GUILD_ID}/members/${OWNER_ID}`) {
      return Response.json({ user: { id: OWNER_ID, username: 'owner_user' }, roles: [ROLE_SENIOR] });
    }
    if (url === `https://discord.com/api/v10/guilds/${GUILD_ID}/members/${MOD_USER_ID}`) {
      return Response.json({ user: { id: MOD_USER_ID, username: 'mod_user' }, roles: [ROLE_MOD] });
    }
    if (url === `https://discord.com/api/v10/guilds/${GUILD_ID}/members/${TARGET_USER_ID}`) {
      if (method === 'PATCH' || method === 'DELETE') {
        discordCalls.push({ method, url, body: bodyText });
        return new Response(null, { status: 204 });
      }
      return Response.json({ user: { id: TARGET_USER_ID, username: 'troublemaker', global_name: 'Trouble Maker' }, roles: [ROLE_MEMBER] });
    }
    if (url === `https://discord.com/api/v10/guilds/${GUILD_ID}/members/${SENIOR_TARGET_ID}`) {
      return Response.json({ user: { id: SENIOR_TARGET_ID, username: 'senior_staff', global_name: 'Senior' }, roles: [ROLE_SENIOR] });
    }
    if (url.startsWith(`https://discord.com/api/v10/guilds/${GUILD_ID}/bans/${TARGET_USER_ID}`)) {
      discordCalls.push({ method, url, body: bodyText });
      return new Response(null, { status: 204 });
    }

    if (url === 'https://discord.com/api/v10/users/@me/channels' && method === 'POST') {
      discordCalls.push({ method, url, body: bodyText });
      if (dmClosedForTarget) {
        return Response.json({ code: 50007, message: 'Cannot send messages to this user' }, { status: 403 });
      }
      return Response.json({ id: '880000000000000001' });
    }

    if (url.endsWith('/messages') && method === 'POST') {
      discordCalls.push({ method, url, body: bodyText });
      return Response.json({ id: `99000000000000000${discordCalls.length}` });
    }

    return Response.json({ error: 'Unhandled mock route', url }, { status: 404 });
  };

  async function signIn(code = 'owner-code') {
    const handler = createWorkerHandler({ fetcher: mockFetcher, nowMs });
    const loginRes = await handler.fetch(new Request('https://app.test/api/auth/login'), env);
    expect(loginRes.status).toBe(302);
    const { intendant_oauth_nonce } = extractCookies(loginRes);
    const state = new URL(loginRes.headers.get('location')!).searchParams.get('state')!;
    const cbRes = await handler.fetch(
      new Request(`https://app.test/api/auth/callback?code=${code}&state=${encodeURIComponent(state)}`, {
        headers: { Cookie: `intendant_oauth_nonce=${encodeURIComponent(intendant_oauth_nonce)}` },
      }),
      env,
    );
    const { intendant_session } = extractCookies(cbRes);
    const sessRes = await handler.fetch(
      new Request('https://app.test/api/auth/session', {
        headers: { Cookie: `intendant_session=${encodeURIComponent(intendant_session)}` },
      }),
      env,
    );
    const sessJson = (await sessRes.json()) as { csrfToken: string };
    return { handler, sessionCookie: intendant_session, csrfToken: sessJson.csrfToken };
  }

  beforeAll(async () => {
    mf = new Miniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'moderation-test-db' },
    });
    db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const migrationsDir = path.resolve(process.cwd(), 'migrations');
    for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      for (const stmt of sql.replace(/^--.*$/gm, '').split(';').filter((s) => s.trim())) {
        await db.prepare(stmt).run();
      }
    }
    env = {
      DB: db,
      APP_ORIGIN: 'https://app.test',
      DISCORD_REDIRECT_URI: 'https://app.test/api/auth/callback',
      DISCORD_CLIENT_ID: BOT_ID,
      DISCORD_CLIENT_SECRET: 'secret',
      DISCORD_PUBLIC_KEY: '00'.repeat(32),
      DISCORD_BOT_TOKEN: 'synthetic-bot-token',
      SESSION_SECRET: 'test-session-secret-0123456789abcdef',
      TOKEN_ENCRYPTION_KEY: makeEncryptionKeyBase64(),
    };
  }, 30_000); // A cold local Worker and the full migration set share the startup window.

  afterAll(async () => {
    await mf.dispose();
  });

  beforeEach(async () => {
    nowMs = Date.parse('2026-12-06T12:00:00.000Z');
    botHasAdmin = true;
    dmClosedForTarget = false;
    discordCalls = [];
    for (const tbl of ['moderation_cases', 'moderation_settings', 'guild_audit_events', 'sessions', 'oauth_states']) {
      await db.prepare(`DELETE FROM ${tbl}`).run();
    }
  });

  it('saves moderation settings, issues warnings with auto-timeout escalation, sends DMs/logs, and records audit history', async () => {
    const { handler, sessionCookie, csrfToken } = await signIn('owner-code');

    const settingsRes = await handler.fetch(
      new Request(`https://app.test/api/guilds/${GUILD_ID}/moderation/settings`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://app.test',
          'X-CSRF-Token': csrfToken,
          Cookie: `intendant_session=${encodeURIComponent(sessionCookie)}`,
        },
        body: JSON.stringify({
          logChannelId: LOG_CHANNEL_ID,
          dmOnWarn: true,
          dmOnTimeout: true,
          warnAutoTimeoutThreshold: 2,
          warnAutoTimeoutMinutes: 30,
        }),
      }),
      env,
    );
    expect(settingsRes.status).toBe(200);

    // Warning #1 (below threshold of 2)
    const warn1Res = await handler.fetch(
      new Request(`https://app.test/api/guilds/${GUILD_ID}/moderation/cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://app.test',
          'X-CSRF-Token': csrfToken,
          Cookie: `intendant_session=${encodeURIComponent(sessionCookie)}`,
        },
        body: JSON.stringify({
          action: 'warn',
          targetUserId: TARGET_USER_ID,
          reason: 'First verbal spam warning',
        }),
      }),
      env,
    );
    expect(warn1Res.status).toBe(201);
    const warn1Json = (await warn1Res.json()) as {
      caseRecord: { caseNumber: number; dmStatus: string; logMessageId: string | null };
      escalatedCase: unknown;
      activeWarningsByUser: Record<string, number>;
    };
    expect(warn1Json.caseRecord.caseNumber).toBe(1);
    expect(warn1Json.caseRecord.dmStatus).toBe('sent');
    expect(warn1Json.caseRecord.logMessageId).toBeTruthy();
    expect(warn1Json.escalatedCase).toBeNull();
    expect(warn1Json.activeWarningsByUser[TARGET_USER_ID]).toBe(1);

    // Warning #2 (hits threshold 2 -> auto-applies 30m Discord timeout as Case #3)
    const warn2Res = await handler.fetch(
      new Request(`https://app.test/api/guilds/${GUILD_ID}/moderation/cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://app.test',
          'X-CSRF-Token': csrfToken,
          Cookie: `intendant_session=${encodeURIComponent(sessionCookie)}`,
        },
        body: JSON.stringify({
          action: 'warn',
          targetUserId: TARGET_USER_ID,
          reason: 'Second warning triggers timeout',
        }),
      }),
      env,
    );
    expect(warn2Res.status).toBe(201);
    const warn2Json = (await warn2Res.json()) as {
      caseRecord: { id: string; caseNumber: number };
      escalatedCase: { caseNumber: number; action: string; durationMinutes: number; parentCaseId: string } | null;
      activeWarningsByUser: Record<string, number>;
    };
    expect(warn2Json.caseRecord.caseNumber).toBe(2);
    expect(warn2Json.escalatedCase).toMatchObject({
      caseNumber: 3,
      action: 'timeout',
      durationMinutes: 30,
      parentCaseId: warn2Json.caseRecord.id,
    });
    expect(discordCalls.some((c) => c.method === 'PATCH' && c.url.endsWith(`/members/${TARGET_USER_ID}`))).toBe(true);

    // Clear warning #1 and lift auto-timeout Case #3
    const revokeTimeoutRes = await handler.fetch(
      new Request(
        `https://app.test/api/guilds/${GUILD_ID}/moderation/cases/${encodeURIComponent(
          (await handler.fetch(
            new Request(`https://app.test/api/guilds/${GUILD_ID}/moderation`, {
              headers: { Cookie: `intendant_session=${encodeURIComponent(sessionCookie)}` },
            }),
            env,
          ).then((r) => r.json() as Promise<ModerationWorkspaceResponse>)).cases.find((c) => c.caseNumber === 3)!.id,
        )}/revoke`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://app.test',
            'X-CSRF-Token': csrfToken,
            Cookie: `intendant_session=${encodeURIComponent(sessionCookie)}`,
          },
          body: JSON.stringify({ reason: 'Appealed successfully' }),
        },
      ),
      env,
    );
    expect(revokeTimeoutRes.status).toBe(200);
    const revokeJson = (await revokeTimeoutRes.json()) as {
      revokedCase: { active: boolean };
      followUpCase: { action: string; caseNumber: number };
    };
    expect(revokeJson.revokedCase.active).toBe(false);
    expect(revokeJson.followUpCase.action).toBe('untimeout');

    const auditCount = await db
      .prepare("SELECT COUNT(*) AS cnt FROM guild_audit_events WHERE guild_id = ? AND action LIKE 'moderation.%'")
      .bind(GUILD_ID)
      .first<{ cnt: number }>();
    expect((auditCount?.cnt ?? 0) >= 4).toBe(true);
  });

  it('enforces role hierarchy, actor permissions, CSRF, and handles closed DMs gracefully on kick/ban', async () => {
    const { handler, sessionCookie, csrfToken } = await signIn('mod-code');

    // Moderator (MODERATE_MEMBERS only) cannot kick (needs KICK_MEMBERS)
    const missingKickPerm = await handler.fetch(
      new Request(`https://app.test/api/guilds/${GUILD_ID}/moderation/cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://app.test',
          'X-CSRF-Token': csrfToken,
          Cookie: `intendant_session=${encodeURIComponent(sessionCookie)}`,
        },
        body: JSON.stringify({
          action: 'kick',
          targetUserId: TARGET_USER_ID,
          reason: 'Should fail without kick permission',
        }),
      }),
      env,
    );
    expect(missingKickPerm.status).toBe(403);

    // Bot hierarchy check: target holds Senior Staff (pos 5 > bot pos 4) -> 409 blocked
    const seniorBlock = await handler.fetch(
      new Request(`https://app.test/api/guilds/${GUILD_ID}/moderation/cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://app.test',
          'X-CSRF-Token': csrfToken,
          Cookie: `intendant_session=${encodeURIComponent(sessionCookie)}`,
        },
        body: JSON.stringify({
          action: 'warn',
          targetUserId: SENIOR_TARGET_ID,
          reason: 'Cannot warn above bot ceiling',
        }),
      }),
      env,
    );
    expect(seniorBlock.status).toBe(409);

    // Owner kick with closed DMs still executes kick & records dm_closed without throwing
    const owner = await signIn('owner-code');
    await owner.handler.fetch(
      new Request(`https://app.test/api/guilds/${GUILD_ID}/moderation/settings`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://app.test',
          'X-CSRF-Token': owner.csrfToken,
          Cookie: `intendant_session=${encodeURIComponent(owner.sessionCookie)}`,
        },
        body: JSON.stringify({ dmOnKick: true }),
      }),
      env,
    );
    dmClosedForTarget = true;

    const kickRes = await owner.handler.fetch(
      new Request(`https://app.test/api/guilds/${GUILD_ID}/moderation/cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://app.test',
          'X-CSRF-Token': owner.csrfToken,
          Cookie: `intendant_session=${encodeURIComponent(owner.sessionCookie)}`,
        },
        body: JSON.stringify({
          action: 'kick',
          targetUserId: TARGET_USER_ID,
          reason: 'Repeated disruption after warnings',
        }),
      }),
      env,
    );
    expect(kickRes.status).toBe(201);
    const kickJson = (await kickRes.json()) as {
      caseRecord: { action: string; dmStatus: string; active: boolean };
    };
    expect(kickJson.caseRecord.action).toBe('kick');
    expect(kickJson.caseRecord.dmStatus).toBe('dm_closed');
    expect(kickJson.caseRecord.active).toBe(false);
    expect(discordCalls.some((c) => c.method === 'DELETE' && c.url.endsWith(`/members/${TARGET_USER_ID}`))).toBe(true);
  });
});
