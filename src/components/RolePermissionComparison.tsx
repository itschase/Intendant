import { useState } from 'react';
import { StudioSelect } from '@/components/ui/studio-select';
import type { GuildRoleItem, GuildRolesResponse, RoleChannelOverwriteSummary, RoleMeaningfulPermission } from '../../shared/types';

function PermissionList({ title, permissions }: { title: string; permissions: RoleMeaningfulPermission[] }) {
  return <li className="min-w-0 rounded-md border border-border p-3">
    <h4 className="break-words text-sm font-medium">{title}</h4>
    {permissions.length ? <ul className="list-disc space-y-1 pl-4 text-sm text-muted-foreground">
      {permissions.map(permission => <li key={permission.key}>{permission.label}</li>)}
    </ul> : <p className="text-sm text-muted-foreground">None in this comparison.</p>}
  </li>;
}

function ChannelOverwriteColumn({ role, overwrite }: { role: GuildRoleItem; overwrite?: RoleChannelOverwriteSummary }) {
  return <div className="min-w-0 rounded-md border border-border p-3">
    <h5 className="break-words text-sm font-medium">{role.name}</h5>
    {overwrite ? <dl className="mt-2 space-y-2 text-sm">
      <div><dt className="font-medium">Explicit allow</dt>
        <dd className="text-muted-foreground">{overwrite.allowedLabels.join(', ') || 'None listed'}</dd></div>
      <div><dt className="font-medium">Explicit deny</dt>
        <dd className="text-muted-foreground">{overwrite.deniedLabels.join(', ') || 'None listed'}</dd></div>
    </dl> : <p className="mt-2 text-sm text-muted-foreground">No direct overwrite listed for this role.</p>}
  </div>;
}

function ObservedChannelComparison({ first, second, checkedVisibleChannels }: {
  first: GuildRoleItem; second: GuildRoleItem; checkedVisibleChannels: number;
}) {
  const [channelId, setChannelId] = useState('');
  const channels = [...new Map([...first.channelOverwrites, ...second.channelOverwrites]
    .map(item => [item.channelId, item])).values()]
    .sort((a, b) => a.channelName.localeCompare(b.channelName) || a.channelId.localeCompare(b.channelId));
  const nameCounts = new Map<string,number>();
  for (const channel of channels) nameCounts.set(channel.channelName,(nameCounts.get(channel.channelName)??0)+1);
  const selected = channels.find(item => item.channelId === channelId);
  return <section aria-label="Observed channel overwrite comparison" className="min-w-0 space-y-2 border-t border-border pt-3">
    <h4 className="text-sm font-medium">Observed channel overwrites</h4>
    <p className="text-xs text-muted-foreground">Only named allow and deny entries on checked visible channels ({checkedVisibleChannels}). This does not calculate effective access, inheritance, or category and member effects.</p>
    {channels.length ? <StudioSelect label="Channel to compare" value={selected?.channelId ?? ''} onChange={setChannelId}
      options={channels.map(channel => ({ value:channel.channelId, label:'#'+channel.channelName+' ('+channel.channelType+((nameCounts.get(channel.channelName)??0)>1?' · '+channel.channelId:'')+')' }))} />
      : <p className="text-sm text-muted-foreground">No direct overwrites for these roles in the checked visible channels.</p>}
    {selected ? <div className="grid gap-2 sm:grid-cols-2">
      <ChannelOverwriteColumn role={first} overwrite={first.channelOverwrites.find(item => item.channelId === selected.channelId)} />
      <ChannelOverwriteColumn role={second} overwrite={second.channelOverwrites.find(item => item.channelId === selected.channelId)} />
    </div> : null}
    {channelId && !selected && channels.length > 0 && <p className="text-xs text-muted-foreground">The previously selected channel is not in the loaded list. Choose another channel.</p>}
  </section>;
}

export function RolePermissionComparison({ roles, historical, coverage }: {
  roles: GuildRoleItem[]; historical: boolean; coverage: GuildRolesResponse['channelCoverage'];
}) {
  const [firstId, setFirstId] = useState('');
  const [secondId, setSecondId] = useState('');
  const first = roles.find(role => role.id === firstId);
  const second = roles.find(role => role.id === secondId);
  const chosen = first && second && first.id !== second.id;
  const firstKeys = new Set(first?.meaningfulPermissions.map(permission => permission.key));
  const secondKeys = new Set(second?.meaningfulPermissions.map(permission => permission.key));
  const options = (other?: GuildRoleItem) => roles.map(role => ({
    value: role.id,
    label: role.name + ' (position ' + role.position + ')',
    disabled: role.id === other?.id,
  }));

  return <details className="min-w-0 rounded-lg border border-border bg-card px-4 py-3">
    <summary className="cursor-pointer text-sm font-medium">Compare two roles</summary>
    <section aria-label="Role permission comparison" className="mt-3 space-y-3">
      <p className="text-sm text-muted-foreground">Compare the known server-wide permissions granted directly by each role. This does not show effective member access or which roles Intendant can manage.</p>
      {historical && <p className="text-sm text-muted-foreground">Previous observation only. Current permissions have not been confirmed.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <StudioSelect label="First role" value={first?.id ?? ''} options={options(second)} onChange={setFirstId} />
        <StudioSelect label="Second role" value={second?.id ?? ''} options={options(first)} onChange={setSecondId} />
      </div>
      {(firstId && !first || secondId && !second) && <p className="text-sm text-muted-foreground">A selected role is no longer in the loaded list. Choose a role again.</p>}
      {chosen ? <>
        <ul aria-label="Direct permission differences" className="grid gap-2 lg:grid-cols-3">
          <PermissionList title={'Only ' + first.name} permissions={first.meaningfulPermissions.filter(permission => !secondKeys.has(permission.key))} />
          <PermissionList title={'Only ' + second.name} permissions={second.meaningfulPermissions.filter(permission => !firstKeys.has(permission.key))} />
          <PermissionList title="Both roles" permissions={first.meaningfulPermissions.filter(permission => secondKeys.has(permission.key))} />
        </ul>
        {(first.hasAdministrator || second.hasAdministrator) && <p className="text-sm text-muted-foreground">Administrator is present on at least one role. This list does not expand Administrator into every permission.</p>}
        {first.rawPermissions !== second.rawPermissions && <p className="text-xs text-muted-foreground">The raw permission values differ. This comparison only lists permissions Intendant names in the role inspector.</p>}
        {!historical && coverage.status === 'partial_verified' && coverage.checkedVisibleChannels > 0
          ? <ObservedChannelComparison key={first.id+':'+second.id} first={first} second={second} checkedVisibleChannels={coverage.checkedVisibleChannels} />
          : <p className="text-xs text-muted-foreground">Channel overwrites are hidden until current channel visibility is verified.</p>}
      </> : <p className="text-sm text-muted-foreground">Select two different roles from this server.</p>}
    </section>
  </details>;
}
