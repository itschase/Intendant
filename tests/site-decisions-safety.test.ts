import { afterEach, expect, it, vi } from 'vitest';
import { sqliteD1 } from './sqlite-d1';
import { decideSiteApplication } from '../worker/lib/site-decisions';
import { handleSiteAccessReviewInteraction } from '../worker/lib/site-interaction';
import { resolveUserSiteAccessSnapshot } from '../worker/lib/site-access';
import { buildReviewCustomId } from '../shared/site-access';
import type { Env } from '../worker/types';

const open: ReturnType<typeof sqliteD1>[] = [];
afterEach(() => { for (const f of open.splice(0)) f.close(); });
function fixture() {
  const f = sqliteD1(); open.push(f);
  const env = { DB: f.db, MASTER_ADMINISTRATOR: '900000000000000001', DISCORD_CLIENT_ID: '900000000000000002' } as Env;
  f.sqlite.prepare(`INSERT INTO site_access_applications (id,user_id,status,username,purpose,submitted_at,created_at,updated_at)
    VALUES ('application','900000000000000003','pending','synthetic-applicant','Community tools','now','now','now')`).run();
  const decide = (action: 'approve' | 'deny' | 'revoke', revision = 1) => decideSiteApplication({ env, applicationId: 'application', action,
    expectedRevision: revision, actorUserId: env.MASTER_ADMINISTRATOR!, actorSource: 'web', appOrigin: 'https://app.example', fetcher: vi.fn(), skipDiscordSync: true });
  return { ...f, env, decide };
}

it('commits exactly one concurrent decision, grant and audit event', async () => {
  const f = fixture();
  const results = await Promise.all([f.decide('approve'), f.decide('deny')]);
  expect(results.filter(r => r.ok)).toHaveLength(1);
  expect(f.sqlite.prepare('SELECT COUNT(*) AS n FROM site_access_events').get()!.n).toBe(1);
  expect(f.sqlite.prepare('SELECT status FROM site_access_grants').get()!.status).toBe('approved');
  const revoke = await f.decide('revoke', 2); expect(revoke.ok).toBe(true);
  expect((await f.decide('approve', 1)).ok).toBe(false);
  expect(f.sqlite.prepare('SELECT status FROM site_access_grants').get()!.status).toBe('revoked');
});

it('rolls the whole decision back if audit persistence fails', async () => {
  const f = fixture();
  f.sqlite.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON site_access_events BEGIN SELECT RAISE(ABORT, 'synthetic audit outage'); END;");
  await expect(f.decide('approve')).rejects.toThrow('synthetic audit outage');
  expect(f.sqlite.prepare('SELECT status FROM site_access_applications').get()!.status).toBe('pending');
  expect(f.sqlite.prepare('SELECT COUNT(*) AS n FROM site_access_grants').get()!.n).toBe(0);
});

it('refuses Discord actions with missing or mismatched persisted message associations', async () => {
  const f = fixture();
  f.sqlite.prepare(`INSERT INTO site_access_notification_deliveries
    (id,application_id,guild_id,channel_id,discord_message_id,status,created_at,updated_at)
    VALUES ('delivery','application','guild','channel','message','sent','now','now')`).run();
  const payload = { type: 3, member: { user: { id: f.env.MASTER_ADMINISTRATOR } }, data: { custom_id: buildReviewCustomId('approve', 'application', 1) } };
  const response = await handleSiteAccessReviewInteraction(payload, f.env, vi.fn());
  expect(await response.json()).toMatchObject({ type: 4, data: { content: expect.stringContaining('does not match') } });
  expect(f.sqlite.prepare('SELECT status FROM site_access_applications').get()!.status).toBe('pending');
});

it('acknowledges a signed decision before background work and sends no real Discord request', async () => {
  const f = fixture(); const work: Promise<unknown>[] = [];
  const fetcher = vi.fn(async () => Response.json({}));
  const response = await handleSiteAccessReviewInteraction({ type: 3, token: 'synthetic-interaction-token', member: { user: { id: f.env.MASTER_ADMINISTRATOR } },
    data: { custom_id: buildReviewCustomId('approve', 'application', 1) } }, f.env, fetcher, { waitUntil: promise => work.push(promise) });
  expect(await response.json()).toEqual({ type: 5, data: { flags: 64 } });
  await Promise.all(work);
  expect(fetcher).toHaveBeenCalledOnce();
});

it('lets a denied applicant reapply after cooldown without granting dashboard access', async () => {
  const f = fixture();
  f.env.SITE_ACCESS_ENFORCEMENT = 'enforced';
  expect((await f.decide('deny')).ok).toBe(true);
  const user = '900000000000000003';
  const before = await resolveUserSiteAccessSnapshot(f.env, user);
  expect(before).toMatchObject({ status: 'denied', allowed: false, canApply: false });
  const after = await resolveUserSiteAccessSnapshot(f.env, user, { nowMs: Date.parse(before.cooldownUntil!) + 1 });
  expect(after).toMatchObject({ status: 'denied', allowed: false, canApply: true });
  f.sqlite.prepare("UPDATE site_access_applications SET can_reapply=0, cooldown_until=NULL WHERE id='application'").run();
  expect(await resolveUserSiteAccessSnapshot(f.env, user, { nowMs: Date.parse(before.cooldownUntil!) + 1 }))
    .toMatchObject({ allowed: false, canApply: true });
});
