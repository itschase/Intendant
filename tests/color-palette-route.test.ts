import { beforeEach, expect, it, vi } from 'vitest';
import { handleColorPalettes } from '../worker/routes/color-palettes';
import { resolveAuthenticatedSession } from '../worker/routes/auth';
import { authorizeGuildLive } from '../worker/routes/guilds';
import { listColorPalettes, updateColorPalette } from '../worker/lib/color-palettes';
import { verifyCsrfHeader, verifySameOrigin } from '../worker/lib/http';
import type { Env } from '../worker/types';

vi.mock('../worker/routes/auth', () => ({ resolveAuthenticatedSession: vi.fn() }));
vi.mock('../worker/routes/guilds', () => ({ authorizeGuildLive: vi.fn() }));
vi.mock('../worker/lib/embeds-store', () => ({ ensureGuildParentRow: vi.fn() }));
vi.mock('../worker/lib/color-palettes', () => ({
  listColorPalettes: vi.fn(), createColorPalette: vi.fn(), updateColorPalette: vi.fn(), deleteColorPalette: vi.fn(),
}));
vi.mock('../worker/lib/http', async importOriginal => ({
  ...await importOriginal<typeof import('../worker/lib/http')>(), verifyCsrfHeader: vi.fn(), verifySameOrigin: vi.fn(),
}));
const guild = '100000000000000001';
const id = '12345678-1234-1234-1234-123456789abc';
const member = '200000000000000001';
const env = { DB: {} } as Env;
const path = 'https://example.test/api/guilds/' + guild + '/color-palettes';
const draft = { name: 'Example', colors: { background: '#000000', foreground: '#ffffff', accent: '#123456' } };
const send = (method = 'GET', body?: object) => handleColorPalettes(new Request(path, {
  method, body: body ? JSON.stringify(body) : undefined,
}), env, guild, vi.fn());

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveAuthenticatedSession).mockResolvedValue({ session: { user_id: member, csrf_token_hash: 'hash' } } as Awaited<ReturnType<typeof resolveAuthenticatedSession>>);
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: true, guild: { id: guild, owner: true, name: 'Test', icon: null, permissions: '32' }, reason: 'owner' });
  vi.mocked(verifySameOrigin).mockReturnValue(true);
  vi.mocked(verifyCsrfHeader).mockResolvedValue(true);
});

it('does not read palettes without verified guild authority', async () => {
  vi.mocked(authorizeGuildLive).mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) });
  expect((await send()).status).toBe(403);
  expect(listColorPalettes).not.toHaveBeenCalled();
});

it('lets managers read but requires owner and CSRF for writes', async () => {
  vi.mocked(listColorPalettes).mockResolvedValue({ palettes: [], next: null });
  vi.mocked(authorizeGuildLive).mockResolvedValueOnce({ ok: true, guild: { id: guild, owner: false, name: 'Test', icon: null, permissions: '32' }, reason: 'manage_guild' })
    .mockResolvedValueOnce({ ok: true, guild: { id: guild, owner: false, name: 'Test', icon: null, permissions: '32' }, reason: 'manage_guild' });
  expect((await send()).status).toBe(200);
  expect(listColorPalettes).toHaveBeenCalledWith(env.DB, guild, '');
  expect((await send('PATCH', { ...draft, id, version: 1 })).status).toBe(403);
  vi.mocked(verifyCsrfHeader).mockResolvedValueOnce(false);
  expect((await send('PATCH', { ...draft, id, version: 1 })).status).toBe(403);
  expect(updateColorPalette).not.toHaveBeenCalled();
  vi.mocked(updateColorPalette).mockResolvedValueOnce(null);
  expect((await send('PATCH', { ...draft, id, version: 1 })).status).toBe(409);
  expect(updateColorPalette).toHaveBeenCalledExactlyOnceWith(env.DB, guild, member, id, 1, draft);
});