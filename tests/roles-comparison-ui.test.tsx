// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RolesPermissionsView } from '@/components/RolesPermissionsView';
import { FIXTURE_GUILDS, FIXTURE_GUILD_ROLES } from '@/fixture/fixture-data';
import type { RoleMeaningfulPermission } from '../shared/types';

const [alder, birch] = FIXTURE_GUILDS.map(guild => FIXTURE_GUILD_ROLES[guild.id]);
const permission = (key: string, label: string): RoleMeaningfulPermission => ({ key, label, category:'general', description:'' });
const firstOnly = permission('first','Fixture role grant');
const secondOnly = permission('second','Fixture moderation grant');
const shared = permission('shared','Fixture shared grant');
const rolesData = { ...alder, roles: [
  { ...alder.roles[0], name:'Alpha role', hasAdministrator:true, rawPermissions:'9', meaningfulPermissions:[firstOnly,shared] },
  { ...alder.roles[1], name:'Beta role', hasAdministrator:false, rawPermissions:'5', meaningfulPermissions:[secondOnly,shared] },
]};
const refresh = vi.fn();
const props = { guildName: alder.guild.name, rolesData, loading:false, isRefreshing:false, error:null, isFixture:true,
  onRefresh:refresh, onNavigateSetup:vi.fn() };
beforeEach(() => {
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches:false, addEventListener:vi.fn(), removeEventListener:vi.fn() })));
  Element.prototype.scrollIntoView ??= vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

function compare() {
  const details=screen.getByText('Compare two roles').closest('details')!;
  details.open=true;
  return within(screen.getByRole('region',{name:'Role permission comparison'}));
}
async function pick(label:string, name:RegExp) {
  const field=screen.getByRole('combobox',{name:label});
  field.focus();
  fireEvent.keyDown(field,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name}),{key:'Enter'});
}
it('compares only direct grants, without modifying roles or depending on the current search',async()=>{
  render(<RolesPermissionsView {...props} searchQuery="no matching role" />);
  const comparison=compare();
  await pick('First role',/Alpha role/);
  await pick('Second role',/Beta role/);
  const groups=within(comparison.getByRole('list',{name:'Direct permission differences'})).getAllByRole('heading');
  expect(groups.map(group=>group.textContent)).toEqual(['Only Alpha role','Only Beta role','Both roles']);
  expect(groups[0].parentElement).toHaveTextContent('Fixture role grant');
  expect(groups[1].parentElement).toHaveTextContent('Fixture moderation grant');
  expect(groups[2].parentElement).toHaveTextContent('Fixture shared grant');
  expect(comparison.getByText(/does not show effective member access/)).toBeVisible();
  expect(comparison.getByText(/does not expand Administrator/)).toBeVisible();
  expect(refresh).not.toHaveBeenCalled();
});
it('labels stale comparisons and clears them on loss of authority or a different server',async()=>{
  const {rerender}=render(<RolesPermissionsView {...props} />);
  await pickFromOpenComparison();
  rerender(<RolesPermissionsView {...props} error="Discord unavailable" />);
  expect(compare().getByText(/Previous observation only/)).toBeVisible();
  rerender(<RolesPermissionsView {...props} rolesData={{ ...rolesData, userAuthority:{ ...rolesData.userAuthority, authorized:false, reason:'unavailable' } }} />);
  expect(screen.queryByText('Compare two roles')).not.toBeInTheDocument();
  rerender(<RolesPermissionsView {...props} rolesData={birch} />);
  expect(compare().getByText('Select two different roles from this server.')).toBeVisible();
  expect(screen.queryByText('Fixture role grant')).not.toBeInTheDocument();
});
async function pickFromOpenComparison() {
  compare();
  await pick('First role',/Alpha role/);
  await pick('Second role',/Beta role/);
}
