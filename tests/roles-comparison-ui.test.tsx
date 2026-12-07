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

it('compares only named overwrites for the selected visible channel and hides them on stale or unverified coverage', async () => {
  const lobbyId = '100000000000002009';
  const roleData = {
    ...rolesData,
    channelCoverage:{...rolesData.channelCoverage,status:'partial_verified' as const,checkedVisibleChannels:9},
    roles: [
      {...rolesData.roles[0],channelOverwrites:[
        {channelId:lobbyId,channelName:'lobby',channelType:'text' as const,allowedLabels:['View Channel'],deniedLabels:['Send Messages']},
        {channelId:'100000000000002010',channelName:'staff',channelType:'text' as const,allowedLabels:[],deniedLabels:['Manage Messages']},
      ]},
      {...rolesData.roles[1],channelOverwrites:[
        {channelId:lobbyId,channelName:'lobby',channelType:'text' as const,allowedLabels:['Send Messages'],deniedLabels:[]},
      ]},
    ],
  };
  const {rerender}=render(<RolesPermissionsView {...props} rolesData={roleData} />);
  await pickFromOpenComparison();
  const channelComparison=()=>within(screen.getByRole('region',{name:'Observed channel overwrite comparison'}));
  expect(channelComparison().getByText(/checked visible channels \(9\)/)).toBeInTheDocument();
  await pick('Channel to compare',/#lobby/);
  let [first,second] = channelComparison().getAllByRole('heading',{level:5}).map(heading=>within(heading.parentElement!));
  expect(first.getByText('View Channel')).toBeVisible();
  expect(first.getByText('Send Messages')).toBeVisible();
  expect(second.getByText('Send Messages')).toBeVisible();
  expect(second.getByText('None listed')).toBeVisible();
  await pick('Channel to compare',/#staff/);
  [first,second] = channelComparison().getAllByRole('heading',{level:5}).map(heading=>within(heading.parentElement!));
  expect(first.getByText('Manage Messages')).toBeVisible();
  expect(second.getByText('No direct overwrite listed for this role.')).toBeVisible();
  rerender(<RolesPermissionsView {...props} rolesData={roleData} error="Discord unavailable" />);
  expect(screen.queryByRole('combobox',{name:'Channel to compare'})).not.toBeInTheDocument();
  expect(screen.queryByText('#staff (text)')).not.toBeInTheDocument();
  rerender(<RolesPermissionsView {...props} rolesData={{...roleData,channelCoverage:{...roleData.channelCoverage,status:'unknown'}}} />);
  expect(screen.queryByRole('region',{name:'Observed channel overwrite comparison'})).not.toBeInTheDocument();
  expect(refresh).not.toHaveBeenCalled();
});

function permissionsReview() {
  screen.getByText('Review workflow permissions').closest('details')!.open = true;
  return within(screen.getByRole('region', { name: 'Workflow permission review' }));
}

it('checks a real selected channel and role independently, without refreshing or editing', async () => {
  render(<RolesPermissionsView {...props} rolesData={{ ...alder, deliveryChannels: [
    { id: '10', name: 'operations', type: 'text', canSend: true, canEmbed: false, canAttach: true, canManageWebhooks: false },
    { id: '11', name: 'non-posting', type: 'text', canSend: false, canEmbed: false, canAttach: false, canManageWebhooks: false },
  ] }} />);
  const review = permissionsReview();
  expect(review.queryByText('Permission met')).not.toBeInTheDocument();
  fireEvent.keyDown(review.getByRole('combobox', { name: 'Delivery channel to review' }), { key: 'Enter' });
  const channelSearch = await screen.findByRole('combobox', { name: 'Search channels' });
  fireEvent.change(channelSearch, { target: { value: 'oper' } });
  fireEvent.keyDown(channelSearch, { key: 'Enter' });
  const observed = within(review.getByRole('list', { name: 'Observed delivery permissions' }));
  expect(observed.getByText('Post a text message').closest('li')).toHaveTextContent('Permission met');
  expect(observed.getByText('Post an embed').closest('li')).toHaveTextContent('Enable Embed Links');
  expect(observed.getByText('Post a banner or attachment').closest('li')).toHaveTextContent('Permission met');
  expect(observed.getByText('Create or manage a webhook').closest('li')).toHaveTextContent('Posting as the bot does not require Manage Webhooks');

  await pick('Role to review', /Community Admin/);
  expect(review.getByText('Assign Community Admin').closest('li')).toHaveTextContent('Blocked');
  expect(review.getByText('Assign Community Admin').closest('li')).toHaveTextContent('Intendant must be above');
  await pick('Role to review', /Event Crew/);
  expect(review.getByText('Assign Event Crew').closest('li')).toHaveTextContent('Permission met');
  expect(review.getByText('Assign Event Crew').closest('li')).toHaveTextContent('workflow still need their own checks');
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(review.getByRole('button', { name: 'Recheck permissions' }));
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('does not present channel or role checks as current after refresh failure or server change', async () => {
  const { rerender } = render(<RolesPermissionsView {...props} rolesData={alder} />);
  permissionsReview();
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Delivery channel to review' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: /announcements/ }));
  expect(permissionsReview().getByRole('list', { name: 'Observed delivery permissions' })).toBeVisible();

  rerender(<RolesPermissionsView {...props} rolesData={alder} error="Discord unavailable" />);
  const stale = permissionsReview();
  expect(stale.getByText(/Current permissions are unknown/)).toBeVisible();
  expect(stale.queryByRole('combobox')).not.toBeInTheDocument();

  rerender(<RolesPermissionsView {...props} rolesData={birch} />);
  expect(permissionsReview().getByText(/Channel permissions are unknown/)).toBeVisible();
  expect(permissionsReview().queryByText('Permission met')).not.toBeInTheDocument();

  rerender(<RolesPermissionsView {...props} rolesData={{ ...alder, userAuthority: {
    ...alder.userAuthority, authorized: false, reason: 'unavailable',
  } }} />);
  expect(screen.queryByText('Review workflow permissions')).not.toBeInTheDocument();
});
