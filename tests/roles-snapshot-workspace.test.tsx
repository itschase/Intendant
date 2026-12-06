// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import App from '@/App';
import { AdapterError } from '@/lib/data-adapter';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { FIXTURE_GUILD_ROLES, FIXTURE_GUILDS } from '@/fixture/fixture-data';
import type { GuildRolesResponse } from '../shared/types';

const [alder, birch] = FIXTURE_GUILDS;
const current = FIXTURE_GUILD_ROLES[alder.id];

beforeAll(() => {
  window.matchMedia = vi.fn((media: string) => ({
    matches: false, media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  }));
  Element.prototype.scrollIntoView ??= vi.fn();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
});

async function openRoles(load: () => Promise<GuildRolesResponse>) {
  window.history.replaceState({}, '', '/app/servers/' + alder.id + '/roles');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  vi.spyOn(adapter, 'getGuildRoles').mockImplementation(load);
  render(<App adapter={adapter} />);
  await screen.findByRole('region', { name: 'Role automation' });
  await screen.findByRole('button', { name: 'Refresh roles' });
}
const reloadRoles = () => fireEvent.click(screen.getByRole('button', { name: 'Refresh roles' }));
const automation = () => screen.getByRole('region', { name: 'Role automation' });

it('keeps the latest observation read-only during a bot-side outage and preserves the editor on recovery', async () => {
  let state: 'current' | 'outage' = 'current';
  await openRoles(async () => state === 'current' ? current : {
    ...current, installationStatus: 'unavailable', rateLimited: true, roles: [],
    statusMessage: 'Discord bot role lookup is rate limited.',
  });
  const editor = within(automation()).getByRole('combobox', { name: 'Participation role' });
  state = 'outage';
  reloadRoles();
  await screen.findByText('Discord bot role lookup is rate limited.');
  expect(within(automation()).getByText('Role editing paused')).toBeInTheDocument();
  expect(automation().querySelector('[inert]')).toContainElement(editor);
  state = 'current';
  reloadRoles();
  await waitFor(() => expect(automation().querySelector('[inert]')).toBeNull());
  expect(within(automation()).getByRole('combobox', { name: 'Participation role' })).toBe(editor);
});

it('drops role data if human authority cannot be confirmed or a result returns for the wrong guild', async () => {
  let result: 'current' | 'mismatch' | 'authority' = 'current';
  await openRoles(async () => {
    if (result === 'authority') throw new AdapterError(503, 'DISCORD_API_UNAVAILABLE', 'Could not verify access with Discord.');
    return result === 'mismatch' ? FIXTURE_GUILD_ROLES[birch.id] : current;
  });
  result = 'mismatch';
  reloadRoles();
  expect(await screen.findByText(/did not match this server/)).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Role automation' })).not.toBeInTheDocument();
  result = 'current';
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByRole('region', { name: 'Role automation' });
  result = 'authority';
  reloadRoles();
  expect(await screen.findByText('Could not verify access with Discord.')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Role automation' })).not.toBeInTheDocument();
});
