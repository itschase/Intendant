// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/App';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { RolesPermissionsView } from '@/components/RolesPermissionsView';
import { FIXTURE_GUILDS, FIXTURE_GUILD_ROLES } from '@/fixture/fixture-data';
import { findPermissionAtlasRoles, indexRoleGrants } from '@/lib/permission-atlas';
import type { RoleMeaningfulPermission } from '../shared/types';

const [alder, birch] = FIXTURE_GUILDS.map(guild => FIXTURE_GUILD_ROLES[guild.id]);
const grant = (key: string, label: string): RoleMeaningfulPermission => ({ key, label, category: 'management', description: '' });
const channels = grant('channels', 'Manage Channels');
const messages = grant('messages', 'Manage Messages');
const roles = [
  { ...alder.roles[0], name: 'Atlas Admin', hasAdministrator: true, manageability: 'blocked_hierarchy' as const, meaningfulPermissions: [] },
  { ...alder.roles[1], name: 'Atlas Operator', hasAdministrator: false, manageability: 'manageable' as const, meaningfulPermissions: [messages, channels, channels] },
  { ...alder.roles[2], name: 'Atlas Moderator', hasAdministrator: false, manageability: 'unknown' as const, meaningfulPermissions: [messages] },
];
const inventory = { ...alder, roles };
const onRefresh = vi.fn();
const onReviewRoleAudit = vi.fn();
const props = { guildName: alder.guild.name, rolesData: inventory, loading: false, isRefreshing: false, error: null, isFixture: true,
  onRefresh, onNavigateSetup: vi.fn(), onReviewRoleAudit };
beforeEach(() => {
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  Element.prototype.scrollIntoView ??= vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); history.replaceState({}, '', '/'); });
const atlas = () => within(screen.getByRole('region', {name:'Permission Atlas'}));
function openAtlas() {
  screen.getByText('Permission Atlas').closest('details')!.open = true;
}
async function pick(label: string, name: string) {
  const field = atlas().getByRole('combobox', { name: label });
  field.focus();
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}
const list = () => atlas().getByRole('list', {name:'Matching roles'});

it('indexes direct grants once per role without expanding Administrator or carrying over placement', () => {
  expect(indexRoleGrants(roles).map(entry => [entry.permission.key, entry.roles.size])).toEqual([['channels', 1], ['messages', 2]]);
  expect(findPermissionAtlasRoles(roles, ['messages', 'channels'], 'all', 'all', false).map(row => row.role.name)).toEqual(['Atlas Operator']);
  expect(findPermissionAtlasRoles(roles, ['messages', 'channels'], 'any', 'all', false).map(row => row.role.name)).toEqual(['Atlas Operator', 'Atlas Moderator']);
  expect(findPermissionAtlasRoles(roles, ['messages'], 'any', 'unknown', false).map(row => row.role.name)).toEqual(['Atlas Moderator']);
  expect(findPermissionAtlasRoles(roles, ['messages'], 'any', 'manageable', true)).toHaveLength(2);
});

it('uses the Roles & Permissions entry and preserves the main search while investigating a matching role', async () => {
  render(<RolesPermissionsView {...props} searchQuery="no matching role" />);
  openAtlas();
  await pick('Add a direct permission', 'Manage Channels (1)');
  await pick('Add a direct permission', 'Manage Messages (2)');
  expect(list()).toHaveTextContent('Atlas Operator');
  expect(list()).not.toHaveTextContent('Atlas Moderator');
  expect(list()).not.toHaveTextContent('Atlas Admin');
  await pick('Match permissions', 'Any selected');
  expect(list()).toHaveTextContent('Atlas Moderator');
  await pick('Bot manageability', 'Manageable');
  expect(list()).not.toHaveTextContent('Atlas Moderator');
  fireEvent.click(atlas().getByRole('button', { name: 'Review direct changes for Atlas Operator' }));
  expect(onReviewRoleAudit).toHaveBeenCalledWith(roles[1].id);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(screen.getByRole('searchbox', { name: 'Search roles or permissions' })).toHaveValue('no matching role');
  fireEvent.click(atlas().getByRole('button', { name: 'Clear atlas filters' }));
  expect(atlas().queryByRole('list', { name: 'Matching roles' })).toBeNull();
});

it('drops live claims when refresh fails and removes observations on authority loss or a server change', async () => {
  const { rerender } = render(<RolesPermissionsView {...props} />);
  openAtlas();
  await pick('Add a direct permission', 'Manage Messages (2)');
  await pick('Bot manageability', 'Manageable');
  rerender(<RolesPermissionsView {...props} error="Discord unavailable" />);
  expect(atlas().getByText(/Previous observation/)).toBeVisible();
  expect(list()).toHaveTextContent('Atlas Moderator');
  expect(atlas().queryByRole('combobox', { name:'Bot manageability' })).toBeNull();
  expect(atlas().queryByRole('button', { name: /Review direct changes for/ })).toBeNull();
  rerender(<RolesPermissionsView {...props} rolesData={{ ...inventory, userAuthority: { ...inventory.userAuthority, authorized:false, reason:'unavailable' } }} />);
  expect(screen.queryByText('Permission Atlas')).toBeNull();
  rerender(<RolesPermissionsView {...props} rolesData={birch} />);
  openAtlas();
  expect(atlas().queryByRole('list', { name:'Matching roles' })).toBeNull();
  expect(atlas().queryByText('Atlas Operator')).toBeNull();
});

it('opens on the signed-in fixture route, fetches one inventory, and links to the scoped existing audit panel', async () => {
  history.replaceState({}, '', '/app/servers/' + alder.guild.id + '/roles');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const getRoles = vi.spyOn(adapter, 'getGuildRoles').mockResolvedValue(inventory);
  render(<App adapter={adapter} />);
  await screen.findByText('Permission Atlas', {}, { timeout: 5000 });
  openAtlas();
  await pick('Add a direct permission', 'Manage Channels (1)');
  fireEvent.click(atlas().getByRole('button', { name: 'Review direct changes for Atlas Operator' }));
  expect(await screen.findByRole('heading', { name: 'Example Activity' }, { timeout: 5000 })).toHaveFocus();
  expect(location.search).toBe('?source=discord');
  expect(location.href).not.toContain(roles[1].id);
  expect(getRoles).toHaveBeenCalledExactlyOnceWith(alder.guild.id);
});
