import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { handleCreatorTeams } from '../worker/routes/creator-teams';
import { sha256Hex } from '../worker/lib/crypto';
import { sanitizeAppReturnPath } from '../src/lib/routing';
import { creatorTeamPortalPath, creatorTeamsApiPath } from '../shared/creator-teams';
import type { Env } from '../worker/types';

const guild = '500000000000000001';
const otherGuild = '500000000000000002';
const owner = '500000000000000011';
const alice = '500000000000000012';
const bob = '500000000000000013';
const member = vi.hoisted(() => ({ hash: '', departing: '' }));
vi.mock('../worker/routes/auth', () => ({
  resolveAuthenticatedSession: async (request: Request) => {
    const id = request.headers.get('authorization');
    return id ? { session: { user_id: id, csrf_token_hash: member.hash }, csrfToken: 'fixture-team-token' } : null;
  },
}));
vi.mock('../worker/routes/guilds', () => ({
  authorizeGuildLive: async (auth: { session: { user_id: string } }) =>
    ({ ok: true, reason: auth.session.user_id.endsWith('11') ? 'owner' : 'manage_guild', guild: { name: 'Fixture guild' } }),
}));
vi.mock('../worker/lib/discord-api', () => ({
  fetchDiscordGuildMemberById: async (_env: unknown, _guild: string, id: string) =>
    id !== member.departing ? { user: { id }, pending: false, roles: [] } : null,
}));

let mf: Miniflare;
let env: Env;
beforeAll(async () => {
  member.hash = await sha256Hex('fixture-team-token');
  mf = new Miniflare({ modules: true, script: 'export default {}', d1Databases: { DB: 'creator-teams' } });
  const db = await mf.getD1Database('DB') as unknown as D1Database;
  for (const migration of ['0001_initial.sql', '0032_creator_teams.sql']) {
    for (const sql of readFileSync(resolve(import.meta.dirname, '../migrations', migration), 'utf8')
      .split('\n').filter(line => !line.trim().startsWith('--')).join('\n').split(';').map(s => s.trim()).filter(Boolean)) {
      await db.prepare(sql).run();
    }
  }
  env = { DB: db } as Env;
});
afterAll(async () => { await mf?.dispose(); });

function call(actor: string, { teamId, target = guild, body, invalidCsrf = false, review }: {
  teamId?: string; target?: string; body?: unknown; invalidCsrf?: boolean; review?: string;
} = {}) {
  const pathname = creatorTeamsApiPath(target, teamId);
  return handleCreatorTeams(new Request('https://intendant.test' + pathname + (review ? '?review=' + review : ''), {
    headers: { Authorization: actor, Origin: 'https://intendant.test', 'X-CSRF-Token': invalidCsrf ? 'incorrect' : 'fixture-team-token' },
    method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
  }), env, target, teamId ?? null);
}

it('keeps seats read-only elsewhere and supports submit, idempotent retry, owner review and revoke', async () => {
  expect((await call('', { body: { action: 'create', name: 'Unauthenticated' } })).status).toBe(401);
  expect((await call(alice, { body: { action: 'create', name: 'Nonowner' } })).status).toBe(403);
  expect((await call(owner, { body: { action: 'create', name: 'No CSRF' }, invalidCsrf: true })).status).toBe(403);
  const created = await call(owner, { body: { action: 'create', name: 'Clip review' } });
  expect(created.status).toBe(201);
  const { team: { id: teamId } } = await created.json<{ team: { id: string } }>();
  expect((await call(alice, { teamId })).status).toBe(404);
  expect((await call(owner, { target: otherGuild, body: { action: 'add', teamId, memberId: alice } })).status).toBe(404);
  expect((await call(owner, { body: { action: 'add', teamId, memberId: alice } })).status).toBe(200);
  expect((await call(owner, { body: { action: 'add', teamId, memberId: bob } })).status).toBe(200);
  const draft = { id: 'a'.repeat(32), title: 'New clip', body: 'A candidate caption.', url: 'https://example.org/post' };
  expect((await call(alice, { teamId, body: { ...draft, url: 'javascript:alert(1)' } })).status).toBe(400);
  expect((await call(alice, { teamId, body: draft })).status).toBe(201);
  expect((await call(alice, { teamId, body: draft })).status).toBe(200);
  expect((await call(bob, { teamId, body: draft })).status).toBe(409);
  expect(await (await call(bob, { teamId })).json()).toMatchObject({ drafts: [] });
  expect((await call(alice, { review: teamId })).status).toBe(403);
  expect(await (await call(owner, { review: teamId })).json()).toMatchObject({ drafts: [{ title: draft.title, status: 'pending' }] });
  const sendReview = { action: 'review', teamId, draftId: draft.id, status: 'returned', note: 'Shorten the title.' };
  expect((await call(owner, { target: otherGuild, body: sendReview })).status).toBe(409);
  expect((await call(owner, { body: sendReview })).status).toBe(200);
  expect((await call(owner, { body: { ...sendReview, status: 'approved' } })).status).toBe(409);
  expect(await (await call(alice, { teamId })).json()).toMatchObject({ drafts: [{ title: draft.title, status: 'returned', note: sendReview.note }] });
  member.departing = alice;
  expect((await call(alice, { teamId })).status).toBe(404);
  member.departing = '';
  expect((await call(owner, { body: { action: 'remove', teamId, memberId: alice } })).status).toBe(200);
  expect((await call(alice, { teamId })).status).toBe(404);
  expect((await call(bob, { teamId })).status).toBe(200);
});

it('preserves only the exact public team route on Discord sign-in return', () => {
  const path = creatorTeamPortalPath(guild, 'b'.repeat(32));
  expect(sanitizeAppReturnPath(path)).toBe(path);
  expect(sanitizeAppReturnPath(path + '?unexpected=secret')).toBe(path);
  expect(sanitizeAppReturnPath('https://other.example' + path)).toBe('/');
});
