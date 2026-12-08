// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/App';
import { RolesPermissionsView } from '@/components/RolesPermissionsView';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { FIXTURE_GUILDS, FIXTURE_GUILD_ROLES } from '@/fixture/fixture-data';
import { readRoleViews, roleViewStorageKey, sortVisibleRoles } from '@/lib/role-organizer';

const [alder, birch] = FIXTURE_GUILDS.map(guild => FIXTURE_GUILD_ROLES[guild.id]);
const roles = [
  { ...alder.roles[0], name: 'Zulu 10', position: 100, colorHex: '#2FA651', hoist: false },
  { ...alder.roles[1], name: 'Zulu 2', position: 50, colorHex: '#BB0000', hoist: true },
  { ...alder.roles[2], name: 'Alpha', position: 40, colorHex: null, hoist: false },
];
const data = { ...alder, roles };
const onRefresh = vi.fn();
const props = { accountId: 'operator-1', guildName: alder.guild.name, rolesData: data, loading: false, isRefreshing: false,
  error: null, isFixture: true, onRefresh, onNavigateSetup: vi.fn() };

beforeEach(() => {
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  Element.prototype.scrollIntoView ??= vi.fn();
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); history.replaceState({}, '', '/'); });
async function selectSort(option: string) {
  const trigger = screen.getByRole('combobox', { name: 'Sort roles' });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: option }), { key: 'Enter' });
}
const list = (order = false) => screen.getByRole('region', { name: order ? 'Discord role hierarchy list' : 'Server roles list' });
const listNames = (order = false) => within(list(order)).getAllByRole('listitem').map(row => row.textContent);
const dialog = () => within(screen.getByRole('dialog', { name: 'Saved role views' }));
function openSaved() {
  fireEvent.click(screen.getByRole('button', { name: 'Saved role views' }));
}
function saveView(name: string) {
  fireEvent.change(dialog().getByRole('textbox', { name: 'Name this view' }), { target: { value: name } });
  fireEvent.click(dialog().getByRole('button', { name: 'Save current view' }));
}

it('sorts by natural name, visible color and hoist without mutating Discord order', () => {
  expect(sortVisibleRoles(roles, 'discord')).toBe(roles);
  expect(sortVisibleRoles(roles, 'name').map(row => row.name)).toEqual(['Alpha', 'Zulu 2', 'Zulu 10']);
  expect(sortVisibleRoles(roles, 'color').map(row => row.name)).toEqual(['Zulu 2', 'Zulu 10', 'Alpha']);
  expect(sortVisibleRoles(roles, 'hoisted')[0].name).toBe('Zulu 2');
  expect(roles.map(row => row.position)).toEqual([100, 50, 40]);
});

it('keeps actual hierarchy position visible when switching the list order on the fixture route', async () => {
  history.replaceState({}, '', '/app/servers/' + alder.guild.id + '/roles');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const read = vi.spyOn(adapter, 'getGuildRoles').mockResolvedValue(data);
  render(<App adapter={adapter} />);
  expect(await screen.findByRole('heading', { name: 'Server roles (Discord order)' }, { timeout: 5000 })).toBeVisible();
  expect(listNames(true)[0]).toContain('Zulu 10');
  await selectSort('Name A–Z');
  expect(listNames()[0]).toContain('#40Alpha');
  expect(list()).toHaveTextContent('Discord positions are unchanged.');
  await selectSort('Role color');
  expect(listNames()[0]).toContain('#50Zulu 2');
  expect(within(list()).getByLabelText('Role color #BB0000')).toBeInTheDocument();
  expect(read).toHaveBeenCalledExactlyOnceWith(alder.guild.id);
});

it('restores a saved search and sort after remount, but never across account, server or fixture', async () => {
  const { unmount } = render(<RolesPermissionsView {...props} />);
  await selectSort('Name Z–A');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search roles or permissions' }), { target: { value: 'Zulu' } });
  openSaved();
  saveView('  Staff   sort  ');
  expect(dialog().getByRole('status')).toHaveTextContent('View saved');
  saveView('staff sort');
  expect(dialog().getByRole('alert')).toHaveTextContent('already uses that name');
  unmount();
  const mounted = render(<RolesPermissionsView {...props} />);
  expect(listNames(true)).toHaveLength(3);
  openSaved();
  fireEvent.click(dialog().getByRole('button', { name: 'Staff sort' }));
  expect(screen.getByRole('searchbox')).toHaveValue('Zulu');
  expect(listNames()).toHaveLength(2);
  expect(listNames()[0]).toContain('Zulu 10');
  for (const other of [{ accountId: 'operator-2' }, { rolesData: birch }, { isFixture: false }]) {
    mounted.rerender(<RolesPermissionsView {...props} {...other} />);
    openSaved();
    expect(dialog().queryByRole('button', { name: 'Staff sort' })).toBeNull();
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }));
  }
  mounted.rerender(<RolesPermissionsView {...props} />);
  openSaved();
  fireEvent.click(dialog().getByRole('button', { name: 'Remove view Staff sort' }));
  expect(dialog().queryByRole('button', { name: 'Staff sort' })).toBeNull();
  expect(onRefresh).not.toHaveBeenCalled();
  // Rendering without verified authority never exposes saved-view contents.
  mounted.rerender(<RolesPermissionsView {...props} rolesData={{ ...data, userAuthority: { ...data.userAuthority, authorized: false, reason: 'unavailable' } }} />);
  expect(screen.queryByRole('button', { name: 'Saved role views' })).toBeNull();
});

it('ignores malformed storage and strips fields not part of a personal view', () => {
  const key = roleViewStorageKey('operator-1', alder.guild.id, true)!;
  localStorage.setItem(key, JSON.stringify([
    { name: 'Valid', searchQuery: 'staff', sort: 'name', filter: 'all', extra: 'discard' },
    { name: 'valid', searchQuery: 'another', sort: 'name', filter: 'all' },
    { name: 'Unknown', searchQuery: '', sort: 'broken', filter: 'all' },
  ]));
  expect(readRoleViews(localStorage, key)).toEqual([{ name: 'Valid', searchQuery: 'staff', sort: 'name', filter: 'all' }]);
});

it('applies controlled filter and search together to preserve one route update', () => {
  const key = roleViewStorageKey('operator-1', alder.guild.id, true)!;
  localStorage.setItem(key, JSON.stringify([{ name: 'Staff', searchQuery: 'Zulu', sort: 'color', filter: 'elevated' }]));
  const update = vi.fn();
  const onFilterChange = vi.fn();
  const onSearchChange = vi.fn();
  render(<RolesPermissionsView {...props} searchQuery="" filter="all"
    onRoleViewChange={update} onFilterChange={onFilterChange} onSearchChange={onSearchChange} />);
  openSaved();
  fireEvent.click(dialog().getByRole('button', { name: 'Staff' }));
  expect(update).toHaveBeenCalledExactlyOnceWith({ filter: 'elevated', searchQuery: 'Zulu' });
  expect(onFilterChange).not.toHaveBeenCalled();
  expect(onSearchChange).not.toHaveBeenCalled();
  expect(screen.getByRole('combobox', { name: 'Sort roles' })).toHaveTextContent('Role color');
});
