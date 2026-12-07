// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import App from '@/App';
import { AdapterError } from '@/lib/data-adapter';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { FIXTURE_DISCORD_AUDIT_LOGS, FIXTURE_GUILD_ROLES, FIXTURE_GUILDS } from '@/fixture/fixture-data';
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
  const editor = await within(automation()).findByRole('combobox', { name: 'Participation role' });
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

it('opens the existing Discord log for the selected role without putting its ID in the URL', async () => {
  const role = current.roles.find((entry) => entry.name === 'Moderator')!;
  const audit = FIXTURE_DISCORD_AUDIT_LOGS[alder.id];
  window.history.replaceState({}, '', '/app/servers/' + alder.id + '/roles');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const entry = (id: string, actionLabel: string, actionType: number, targetId: string) =>
    ({ ...audit.entries[0], id, actionLabel, actionType, targetId, reason: null });
  const load = vi.spyOn(adapter, 'getDiscordAuditLog').mockResolvedValue({...audit, entries: [
    entry('1', 'Role updated', 31, role.id),
    entry('2', 'Another role created', 30, current.roles[0].id),
    entry('3', 'Role assigned to a member', 25, role.id),
    entry('4', 'Channel overwrite changed', 14, role.id),
  ]});
  render(<App adapter={adapter} />);
  fireEvent.click(await screen.findByRole('button', { name: /Moderator/ }));
  const roleDetails = await screen.findByRole('complementary', { name: 'Selected role details' });
  fireEvent.click(within(roleDetails).getByRole('button', { name: 'Review direct role changes' }));
  const log = await screen.findByRole('region', { name: 'Discord native audit entries' });
  expect(within(log).getByText('Role updated')).toBeInTheDocument();
  expect(within(log).queryByText('Another role created')).not.toBeInTheDocument();
  expect(within(log).queryByText('Role assigned to a member')).not.toBeInTheDocument();
  expect(within(log).queryByText('Channel overwrite changed')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Direct role changes' })).toHaveAttribute('aria-pressed','true');
  expect(screen.getByRole('heading', { name: 'Example Activity' })).toHaveFocus();
  expect(window.location.search).toBe('?source=discord');
  expect(window.location.href).not.toContain(role.id);
  expect(load).toHaveBeenCalledExactlyOnceWith(alder.id);
});

it('never shows role audit entries or a selected target if Discord withholds audit access', async () => {
  vi.stubGlobal('innerWidth', 390);
  const audit = FIXTURE_DISCORD_AUDIT_LOGS[alder.id];
  window.history.replaceState({}, '', '/app/servers/' + alder.id + '/roles');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  vi.spyOn(adapter, 'getDiscordAuditLog').mockResolvedValue({...audit, status:'missing_permissions'});
  render(<App adapter={adapter} />);
  fireEvent.click(await screen.findByRole('button', { name: /Moderator/ }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Role details' }))
    .getByRole('button', { name: 'Review direct role changes' }));
  expect(await screen.findByText('Discord native audit log not available')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Discord native audit entries' })).not.toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Exact Discord audit filters' })).not.toBeInTheDocument();
});
