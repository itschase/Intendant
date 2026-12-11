import { afterEach, expect, it, vi } from 'vitest';
import { sqliteD1 } from './sqlite-d1';
import { deriveCsrfToken, handleAuthLogout, resolveAuthenticatedSession } from '../worker/routes/auth';
import { encryptString, sha256Hex } from '../worker/lib/crypto';
import { authorizeProtectedSiteRequest, resolveUserSiteAccessSnapshot } from '../worker/lib/site-access';
import { handleAdminCutover, handleAdminDeleteApplication, handleAdminUpdateOwnerProfile, handleGetAccessStatus, handleSubmitAccessApplication } from '../worker/routes/site-access';
import { handleAdminUpdatePage } from '../worker/routes/site-pages';
import { ensureDefaultSiteInitialized } from '../worker/lib/site-publishing';
import type { Env } from '../worker/types';

const open: ReturnType<typeof sqliteD1>[] = [];
afterEach(() => { for (const f of open.splice(0)) f.close(); });
async function sessionFixture(owner = false) {
  const f = sqliteD1(); open.push(f);
  const userId = owner ? '900000000000000001' : '900000000000000002';
  const env = { DB: f.db, APP_ORIGIN: 'https://app.example', DISCORD_CLIENT_ID: '900000000000000003', DISCORD_CLIENT_SECRET: 'synthetic-client-secret',
    DISCORD_REDIRECT_URI: 'https://app.example/api/auth/callback', SESSION_SECRET: 'synthetic-session-secret-for-tests', TOKEN_ENCRYPTION_KEY: '11'.repeat(32),
    MASTER_ADMINISTRATOR: '900000000000000001', SITE_ACCESS_ENFORCEMENT: 'enforced' } as Env;
  async function createSession(sessionUser: string, token: string) {
    const csrf = await deriveCsrfToken(token, env.SESSION_SECRET!);
    const now = Date.now();
    f.sqlite.prepare(`INSERT INTO sessions (id, user_id, username, access_token_encrypted, token_expires_at, csrf_token_hash, expires_at, created_at, updated_at)
      VALUES (?, ?, 'synthetic-user', ?, ?, ?, ?, ?, ?)`)
      .run(await sha256Hex(token), sessionUser, await encryptString('synthetic-access-token', env.TOKEN_ENCRYPTION_KEY!), now + 3600000, await sha256Hex(csrf), now + 3600000, now, now);
    return (path: string, body?: unknown) => new Request('https://app.example' + path, {
      method: body ? 'POST' : 'GET', headers: { cookie: `intendant_session=${token}`, origin: 'https://app.example', 'x-csrf-token': csrf, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  const request = await createSession(userId, 'synthetic-session-token-for-route-tests');
  return { ...f, env, request, userId, createSession };
}

it('revokes every session of the authenticated account while preserving other accounts and ordinary logout', async () => {
  const f = await sessionFixture();
  const second = await f.createSession(f.userId, 'synthetic-session-for-another-browser');
  const third = await f.createSession(f.userId, 'synthetic-session-for-a-third-browser');
  const unrelated = await f.createSession('900000000000000009', 'synthetic-session-for-another-account');
  const invalid = f.request('/api/auth/logout?scope=account', {});
  invalid.headers.delete('x-csrf-token');
  expect((await handleAuthLogout(invalid, f.env)).status).toBe(403);
  expect(await resolveAuthenticatedSession(second('/api/auth/session'), f.env)).not.toBeNull();
  expect((await handleAuthLogout(third('/api/auth/logout', {}), f.env)).status).toBe(200);
  expect(await resolveAuthenticatedSession(third('/api/auth/session'), f.env)).toBeNull();
  expect(await resolveAuthenticatedSession(second('/api/auth/session'), f.env)).not.toBeNull();

  const result = await handleAuthLogout(f.request('/api/auth/logout?scope=account', { userId: '900000000000000009' }), f.env);
  expect(result.status).toBe(200);
  expect(result.headers.get('Set-Cookie')).toContain('Max-Age=0');
  expect(await resolveAuthenticatedSession(f.request('/api/auth/session'), f.env)).toBeNull();
  expect(await resolveAuthenticatedSession(second('/api/auth/session'), f.env)).toBeNull();
  expect(await resolveAuthenticatedSession(unrelated('/api/auth/session'), f.env)).not.toBeNull();
  expect(f.sqlite.prepare("SELECT COUNT(*) AS count FROM sessions WHERE user_id = ? AND access_token_encrypted = '' AND refresh_token_encrypted IS NULL").get(f.userId))
    .toEqual({ count: 3 });
});

it.each([{}, { TURNSTILE_SITE_KEY: 'synthetic-site-key' }, { TURNSTILE_SECRET_KEY: 'synthetic-secret-key' }])('rejects application submission with missing or half-configured CAPTCHA: %j', async keys => {
  const f = await sessionFixture(); Object.assign(f.env, keys);
  const network = vi.fn();
  const response = await handleSubmitAccessApplication(f.request('/api/site/access/applications', { purpose: 'Configure community announcements', turnstileToken: 'dev-local-bypass' }), f.env, network);
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ code: 'TURNSTILE_NOT_CONFIGURED' });
  expect(network).not.toHaveBeenCalled();
  expect(f.sqlite.prepare('SELECT COUNT(*) AS n FROM site_access_applications').get()!.n).toBe(0);
});

it.each([{ success: true }, { success: true, hostname: 'wrong.example', action: 'site_access_apply' }, { success: true, hostname: 'app.example' }, { success: true, hostname: 'app.example', action: 'wrong' }])('rejects success tokens without exact hostname and action: %j', async verification => {
  const f = await sessionFixture(); Object.assign(f.env, { TURNSTILE_SITE_KEY: 'synthetic-site-key', TURNSTILE_SECRET_KEY: 'synthetic-secret-key' });
  const fetcher = vi.fn(async () => Response.json(verification));
  const response = await handleSubmitAccessApplication(f.request('/api/site/access/applications', { purpose: 'Configure community announcements', turnstileToken: 'synthetic-valid-length-token' }), f.env, fetcher);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: 'TURNSTILE_FAILED' });
});

it('blocks access cutover before readiness and preserves owner recovery without an approval row', async () => {
  const f = await sessionFixture(true);
  await ensureDefaultSiteInitialized(f.db);
  expect((await resolveUserSiteAccessSnapshot(f.env, f.userId)).isMaster).toBe(true);
  const response = await handleAdminCutover(f.request('/api/admin/access/cutover', { gateEnabled: true }), f.env);
  expect(response.status).toBe(409);
  expect(f.sqlite.prepare('SELECT gate_enabled FROM site_access_settings').get()?.gate_enabled ?? 0).toBe(0);
});

it('rechecks approval on each protected request, including an existing session after revocation', async () => {
  const f = await sessionFixture();
  const request = f.request('/api/guilds');
  expect((await authorizeProtectedSiteRequest(request, f.env)).ok).toBe(false);
  f.sqlite.prepare(`INSERT INTO site_access_grants (user_id, status, source, granted_by_user_id, granted_at, updated_at) VALUES (?, 'approved', 'manual_id', 'owner', 'now', 'now')`).run(f.userId);
  expect((await authorizeProtectedSiteRequest(request, f.env)).ok).toBe(true);
  f.sqlite.prepare("UPDATE site_access_grants SET status = 'revoked' WHERE user_id = ?").run(f.userId);
  const revoked = await authorizeProtectedSiteRequest(request, f.env);
  expect(revoked.ok).toBe(false);
  if (!revoked.ok) expect(revoked.response.status).toBe(403);
});

it('saves the exact editor payload with conditional revision and rejects stale saves', async () => {
  const f = await sessionFixture(true); await ensureDefaultSiteInitialized(f.db);
  const doc = JSON.parse(f.sqlite.prepare("SELECT draft_doc_json FROM site_pages WHERE id = 'sys_home'").get()!.draft_doc_json as string);
  doc.title = 'Owner edited home';
  const body = { doc, expectedDraftRevision: 1, recordRevision: true };
  expect((await handleAdminUpdatePage(f.request('/api/admin/pages/sys_home', body), f.env, 'sys_home')).status).toBe(200);
  expect((await handleAdminUpdatePage(f.request('/api/admin/pages/sys_home', body), f.env, 'sys_home')).status).toBe(409);
  expect(f.sqlite.prepare("SELECT draft_revision FROM site_pages WHERE id = 'sys_home'").get()!.draft_revision).toBe(2);
});


it('allows only the master administrator to dry-run the submission without writing or notifying', async () => {
  const owner = await sessionFixture(true);
  const input = { ownerTest: true, purpose: 'Test the application for a sample community' };
  const network = vi.fn();
  const result = await handleSubmitAccessApplication(owner.request('/api/access/apply', input), owner.env, network);
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ test: true, access: { isMaster: true } });
  expect(owner.sqlite.prepare('SELECT COUNT(*) AS n FROM site_access_applications').get()?.n).toBe(0);
  expect(owner.sqlite.prepare('SELECT COUNT(*) AS n FROM site_access_grants').get()?.n).toBe(0);
  const other = await sessionFixture();
  expect((await handleSubmitAccessApplication(other.request('/api/access/apply', input), other.env, network)).status).toBe(403);
  expect(network).not.toHaveBeenCalled();
});

it('projects only authorized public Discord artwork and manually supplied links', async () => {
  const f = await sessionFixture(true);
  const asset = 'a_' + 'a'.repeat(32);
  const links = [{ platform: 'GitHub', label: 'Projects', href: 'https://github.com/example' }];
  const fetcher = vi.fn(async () => Response.json({id: f.userId, global_name: 'Example Owner', username: 'example',
    accent_color: 0x313338, avatar: 'c'.repeat(32), banner: 'b'.repeat(32), avatar_decoration_data: { asset },
    email: 'private@example.invalid' }));
  const result = await handleAdminUpdateOwnerProfile(f.request('/api/admin/owner-profile', { syncFromSession: true, socialLinks: links }), f.env, fetcher);
  expect(result.status).toBe(200);
  const json = await result.json() as { ownerProfile: { bannerUrl: string } };
  expect(json).toMatchObject({ ownerProfile: { displayName: 'Example Owner', avatarDecorationAsset: asset, accentColorHex: '#313338', socialLinks: links } });
  expect(json.ownerProfile.bannerUrl).toContain('/banners/');
  expect(JSON.stringify(json)).not.toContain('private@example');
  const rejected = await handleAdminUpdateOwnerProfile(f.request('/api/admin/owner-profile', { socialLinks: [{ platform: 'Website', href: 'javascript:alert(1)' }] }), f.env, fetcher);
  expect(rejected.status).toBe(400);
  const mismatch = vi.fn(async () => Response.json({ id: '900000000000000099', username: 'not-the-owner' }));
  expect((await handleAdminUpdateOwnerProfile(f.request('/api/admin/owner-profile', { syncFromSession: true }), f.env, mismatch)).status).toBe(503);
});

it('returns public history only for the authenticated applicant without fetching Discord', async () => {
  const f = await sessionFixture();
  const insert = f.sqlite.prepare(`INSERT INTO site_access_applications
    (id,user_id,status,username,purpose,submitted_at,created_at,updated_at,internal_note,public_reason)
    VALUES (?,?,'denied','sample','Sample purpose','now','now','now','Reviewer private note','Public reason')`);
  insert.run('own', f.userId);
  insert.run('other', '900000000000000009');
  const fetcher = vi.fn();
  const response = await handleGetAccessStatus(f.request('/api/access/status?includeHistory=1'), f.env, fetcher);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  const body = await response.json();
  expect(body).toMatchObject({ history: [{ id: 'own', status: 'denied', publicReason: 'Public reason' }] });
  expect(JSON.stringify(body)).not.toContain('Reviewer private note');
  expect(fetcher).not.toHaveBeenCalled();
});

it('deletes only the chosen application and its verified Discord card, keeping revoked access and reapplication', async () => {
  const f = await sessionFixture(true);
  const applicant = '900000000000000005';
  const cardId = '900000000000000007';
  const channelId = '900000000000000008';
  const revoked = '2026-01-01T00:00:00.000Z';
  f.env.DISCORD_BOT_TOKEN = 'synthetic-bot-token';
  f.sqlite.prepare(`INSERT INTO site_access_applications (id,user_id,status,username,purpose,submitted_at,created_at,updated_at,can_reapply)
    VALUES ('delete-me',?,'revoked','sample','Sample purpose',?,?,?,1)`).run(applicant, revoked, revoked, revoked);
  f.sqlite.prepare(`INSERT INTO site_access_grants (user_id,status,source,application_id,granted_by_user_id,granted_at,revoked_at,updated_at)
    VALUES (?,'revoked','application','delete-me','owner',?,?,?)`).run(applicant, revoked, revoked, revoked);
  f.sqlite.prepare(`INSERT INTO site_access_notification_deliveries (id,application_id,guild_id,channel_id,discord_message_id,status,created_at,updated_at)
    VALUES ('delivery','delete-me','900000000000000006',?,?,'sent',?,?)`).run(channelId, cardId, revoked, revoked);
  const request = () => {
    const post = f.request('/api/admin/access/applications/delete-me', { expectedRevision: 1 });
    return new Request(post.url, { method: 'DELETE', headers: post.headers, body: JSON.stringify({ expectedRevision: 1 }) });
  };
  const refused = vi.fn(async () => new Response(null, { status: 403 }));
  expect((await handleAdminDeleteApplication(request(), f.env, 'delete-me', refused)).status).toBe(502);
  expect(f.sqlite.prepare("SELECT id FROM site_access_applications WHERE id='delete-me'").get()?.id).toBe('delete-me');
  const deletion = vi.fn(async () => new Response(null, { status: 204 }));
  expect((await handleAdminDeleteApplication(request(), f.env, 'delete-me', deletion)).status).toBe(200);
  expect(deletion).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/channels/' + channelId + '/messages/' + cardId), expect.objectContaining({ method: 'DELETE' }));
  expect(f.sqlite.prepare("SELECT id FROM site_access_applications WHERE id='delete-me'").get()).toBeUndefined();
  expect(await resolveUserSiteAccessSnapshot(f.env, applicant)).toMatchObject({ status: 'revoked', allowed: false, canApply: true });
});
