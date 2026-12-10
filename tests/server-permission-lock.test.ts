import { describe, expect, it, vi } from 'vitest';
import { createServerPermissionCheck, isServerRecoveryRequest, serverPermissionResponse } from '../worker/lib/server-permission-lock';
import type { Env } from '../worker/types';
import { handleCommunityIngest } from '../worker/routes/community-ingest';
import { deriveCommunityGuildKey, signCommunityEvent, communityIntakePath } from '../shared/community-ingest-auth';

const alder = '100000000000000001';
const birch = '200000000000000002';
const bot = '300000000000000003';
const role = '400000000000000004';
const root = 'fixture-only-test-root-not-a-secret';
const db = { prepare: vi.fn(() => { throw Error('No work should be queued'); }) };
const env = { DB: db, REQUIRE_BOT_ADMINISTRATOR: 'true', DISCORD_BOT_TOKEN: 'synthetic-token',
  DISCORD_CLIENT_ID: bot, COMMUNITY_INGEST_ROOT: root } as unknown as Env;

function discord() {
  const admins = new Set([birch]);
  const fetcher = vi.fn<typeof fetch>(async input => {
    const id = String(input).split('/')[6];
    if (String(input).endsWith('/members/' + bot)) return Response.json({ roles: [role] });
    return Response.json({ id, name: 'Fixture', icon: null, roles: [
      { id, permissions: '0', position: 0 },
      { id: role, permissions: admins.has(id) ? '8' : '268435456', position: 1 },
    ] });
  });
  return { fetcher, admins };
}

describe('effective Discord Administrator gate', () => {
  it('keeps checks guild-scoped and rechecks on a fresh operation after restoration', async () => {
    const { fetcher, admins } = discord();
    const check = createServerPermissionCheck(env, fetcher);
    expect(await Promise.all([check(alder), check(alder), check(birch)])).toEqual(['missing', 'missing', 'ready']);
    expect(fetcher).toHaveBeenCalledTimes(4);
    admins.add(alder);
    expect(await createServerPermissionCheck(env, fetcher)(alder)).toBe('ready');
  });

  it('distinguishes lost Administrator from unavailable verification', async () => {
    const failed: typeof fetch = async () => new Response(null, { status: 429, headers: { 'Retry-After': '30' } });
    const result = await createServerPermissionCheck(env, failed)(alder);
    expect(result).toBe('unverified');
    expect(serverPermissionResponse(result)?.status).toBe(503);
    expect(serverPermissionResponse('missing')?.status).toBe(403);
  });

  it('keeps only named recovery endpoints and methods outside the feature lock', () => {
    expect(isServerRecoveryRequest('GET', '')).toBe(true);
    expect(isServerRecoveryRequest('GET', '/issues')).toBe(true);
    expect(isServerRecoveryRequest('POST', '/diagnostics/refresh')).toBe(true);
    expect(isServerRecoveryRequest('POST', '/issues/id/acknowledge')).toBe(true);
    expect(isServerRecoveryRequest('PATCH', '/settings')).toBe(false);
    expect(isServerRecoveryRequest('GET', '/roles')).toBe(false);
    expect(isServerRecoveryRequest('GET', '/issues/anything')).toBe(false);
  });

  it('acknowledges verified member events without recording them while Administrator is missing', async () => {
    const { fetcher } = discord();
    const now = 1800000000000;
    const signed = await signCommunityEvent({ version: 1, guildId: alder, subjectId: '500000000000000005',
      kind: 'member_leave', observedAt: now, sessionId: 'fixture', sequence: 1, member: null },
      await deriveCommunityGuildKey(root, alder), now);
    const result = await handleCommunityIngest(new Request('https://example.com' + communityIntakePath, {
      method: 'POST', ...signed,
    }), env, now, { fetcher });
    expect(result.status).toBe(204);
    expect(db.prepare).not.toHaveBeenCalled();
  });
});
