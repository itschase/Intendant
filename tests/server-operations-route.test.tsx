// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/App';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';

const guild = '100000000000000001';
const path = '/app/servers/' + guild + '/server-operations';

beforeEach(() => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
  matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
}))));
afterEach(() => { cleanup(); window.history.replaceState({}, '', '/'); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('loads one inventory across role operations and keeps the fleet tab inactive until selected', async () => {
  window.history.replaceState({}, '', path + '?ops=order');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const roles = vi.spyOn(adapter, 'getGuildRoles');
  render(<App adapter={adapter} />);
  await screen.findByRole('heading', { name: 'Server Operations', exact: true }, { timeout: 5000 });
  expect(screen.getByRole('tab', { name: 'Role order' })).toHaveAttribute('aria-selected', 'true');
  expect(roles).not.toHaveBeenCalled();
  expect(screen.queryByRole('heading', { name: 'Bulk role display edits' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Load role inventory' }));
  expect(await screen.findByText('Current role inventory loaded.', {}, { timeout: 5000 })).toBeVisible();
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Bulk display edits' }), { key: 'Enter' });
  const panel = await screen.findByRole('tabpanel', { name: 'Bulk display edits' });
  fireEvent.click(within(panel).getByRole('checkbox', { name: 'Moderator' }));
  fireEvent.change(within(panel).getByLabelText('Name for Moderator'), { target: { value: 'Release Moderator' } });
  fireEvent.click(within(panel).getByRole('button', { name: 'Preview changes' }));
  expect(await within(panel).findByText(/Sample preview/)).toBeVisible();
  expect(within(panel).queryByRole('button', { name: 'Apply to Discord' })).toBeNull();
  expect(roles).toHaveBeenCalledExactlyOnceWith(guild);
});
