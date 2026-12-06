import { useState } from 'react';
import { StudioSelect } from '@/components/ui/studio-select';
import type { GuildRoleItem, RoleMeaningfulPermission } from '../../shared/types';

function PermissionList({ title, permissions }: { title: string; permissions: RoleMeaningfulPermission[] }) {
  return <li className="min-w-0 rounded-md border border-border p-3">
    <h4 className="break-words text-sm font-medium">{title}</h4>
    {permissions.length ? <ul className="list-disc space-y-1 pl-4 text-sm text-muted-foreground">
      {permissions.map(permission => <li key={permission.key}>{permission.label}</li>)}
    </ul> : <p className="text-sm text-muted-foreground">None in this comparison.</p>}
  </li>;
}

export function RolePermissionComparison({ roles, historical }: { roles: GuildRoleItem[]; historical: boolean }) {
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
      <p className="text-sm text-muted-foreground">Compare the known server-wide permissions granted directly by each role. This does not show effective member access, channel overrides, or which roles Intendant can manage.</p>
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
      </> : <p className="text-sm text-muted-foreground">Select two different roles from this server.</p>}
    </section>
  </details>;
}
