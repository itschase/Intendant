// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

afterEach(() => {
  cleanup();
  window.history.replaceState({}, '', '/');
  vi.unstubAllGlobals();
});

it('opens a recovery view instead of a direct feature link and shows only recovery navigation', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const detail = adapter.getGuildDetail.bind(adapter);
  vi.spyOn(adapter, 'getGuildDetail').mockImplementation(async id => {
    const result = await detail(id);
    return { ...result, botAccess: { ...result.botAccess, hasAdministratorGrant: false } };
  });
  const roles = vi.spyOn(adapter, 'getGuildRoles');
  window.history.replaceState({}, '', '/app/servers/100000000000000001/roles');
  render(<App adapter={adapter} />);
  const main = within(await screen.findByRole('main'));
  expect(await main.findByRole('heading', { name: 'Administrator permission required' }, { timeout: 8000 })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Creator Hub' })).toBeNull();
  expect(roles).not.toHaveBeenCalled();
  fireEvent.click(main.getByRole('button', { name: 'Open Setup' }));
  expect(window.location.pathname.endsWith('/setup')).toBe(true);
});
