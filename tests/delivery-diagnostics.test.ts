import { expect, it, vi, afterEach } from 'vitest';
import { handleDeliveryDiagnostics } from '../worker/routes/delivery-diagnostics';
import type { Env } from '../worker/types';

const guildId = '100000000000000001';
const mocks = vi.hoisted(() => ({ session: vi.fn(), authorize: vi.fn() }));
vi.mock('../worker/routes/auth', () => ({ resolveAuthenticatedSession: mocks.session }));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: mocks.authorize }));

afterEach(() => vi.resetAllMocks());

it('checks guild authority before bounded reads and withholds owner-only intake from managers', async () => {
  const first = vi.fn().mockResolvedValue({ enabled: 1 });
  const all = vi.fn().mockResolvedValue({ results: [{ status: 'sent', channelId: '200000000000000001', isTest: 0 }] });
  const bind = vi.fn(() => ({ first, all }));
  const prepare = vi.fn(() => ({ bind }));
  const env = { DB: { prepare } } as unknown as Env;
  const request = new Request('https://example.com/api/guilds/' + guildId + '/delivery-diagnostics');
  const fetcher = vi.fn();
  expect((await handleDeliveryDiagnostics(request, env, guildId, fetcher)).status).toBe(401);
  expect(prepare).not.toHaveBeenCalled();
  mocks.session.mockResolvedValue({ session: { user_id: guildId } });
  mocks.authorize.mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 403 }) });
  expect((await handleDeliveryDiagnostics(request, env, guildId, fetcher)).status).toBe(403);
  expect(prepare).not.toHaveBeenCalled();

  mocks.authorize.mockResolvedValueOnce({ ok: true, reason: 'administrator', guild: { id: guildId, owner: false } });
  const manager = await handleDeliveryDiagnostics(request, env, guildId, fetcher);
  expect(await manager.json()).toMatchObject({ guildId, announcements: null, studio: { scheduleConfigured: false, publications: [{ status: 'sent', isTest: false }] },
    providers: expect.arrayContaining([{ label: 'Twitch', state: 'setup-required' }]) });
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(prepare).toHaveBeenCalledWith(expect.stringContaining('LIMIT 12'));
  expect(bind).toHaveBeenCalledWith(guildId);

  mocks.authorize.mockResolvedValueOnce({ ok: true, reason: 'owner', guild: { id: guildId, owner: true } });
  const owner = await handleDeliveryDiagnostics(request, env, guildId, fetcher);
  expect(owner.headers.get('cache-control')).toBe('no-store');
  expect(await owner.json()).toMatchObject({ announcements: { intakeEnabled: true, dispatchEnabled: false } });
  expect(first).toHaveBeenCalledTimes(1);
  expect(fetcher).not.toHaveBeenCalled();
});
