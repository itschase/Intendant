import { useMemo, useRef, useState } from 'react';
import type { GuildRoleItem } from '../../shared/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StudioSelect } from '@/components/ui/studio-select';
import { ATLAS_LIMIT, ATLAS_PAGE_SIZE, findPermissionAtlasRoles, indexRoleGrants, type AtlasMatch, type AtlasPlacement } from '@/lib/permission-atlas';

const placements: Record<AtlasPlacement, string> = {
  all: 'All roles', manageable: 'Manageable', blocked: 'Blocked', unknown: 'Unverified',
};
const placementLabels: Record<GuildRoleItem['manageability'], string> = {
  manageable: 'Manageable by Intendant',
  blocked_everyone: 'Everyone role',
  blocked_managed: 'Integration-managed',
  blocked_hierarchy: 'Above the bot',
  blocked_bot_highest: 'Bot’s highest role',
  blocked_missing_permission: 'Bot lacks Manage Roles',
  unknown: 'Bot manageability unverified',
};

type Props = {
  roles: readonly GuildRoleItem[];
  historical: boolean;
  onReviewRoleAudit?: (id: string) => void;
};

export function PermissionAtlas({ roles, historical, onReviewRoleAudit }: Props) {
  const matchField = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [mode, setMode] = useState<AtlasMatch>('all');
  const [placement, setPlacement] = useState<AtlasPlacement>('all');
  const [loaded, setLoaded] = useState(ATLAS_PAGE_SIZE);
  const entries = useMemo(() => indexRoleGrants(roles), [roles]);
  const labels = useMemo(() => new Map(entries.map(entry => [entry.permission.key, entry.permission.label])), [entries]);
  // Keep a vanished selection explicit instead of treating "Match all" as "Match any".
  const unavailableSelection = selected.some(key => !labels.has(key));
  const matches = unavailableSelection ? []
    : findPermissionAtlasRoles(roles, selected, mode, placement, historical);
  const options = entries.filter(entry => !selected.includes(entry.permission.key)).map(({ permission, roles: granted }) => ({
    value: permission.key, label: permission.label + ' (' + granted.size + ')',
  }));

  return <details className="min-w-0 rounded-lg border border-border bg-card px-4 py-3">
    <summary className="cursor-pointer text-sm font-medium">Permission Atlas</summary>
    <section aria-label="Permission Atlas" className="mt-3 min-w-0 space-y-3">
      <p className="text-sm text-muted-foreground">Find roles by the permissions they grant directly. This does not show effective access for members or channels.</p>
      {historical && <p role="status" className="text-sm text-muted-foreground">Previous observation. Bot manageability and audit links are hidden.</p>}
      {entries.length === 0 && selected.length === 0 ? <p className="text-sm text-muted-foreground">No named permissions in the loaded roles.</p> : <>
        <div className="grid gap-3 md:grid-cols-3">
          <StudioSelect label="Add a direct permission" value="" placeholder="Choose a permission" options={options}
            disabled={!options.length || selected.length >= ATLAS_LIMIT}
            onChange={key => {
              if (labels.has(key)) setSelected(before => before.length >= ATLAS_LIMIT || before.includes(key) ? before : [...before, key]);
              setLoaded(ATLAS_PAGE_SIZE);
            }} />
          <div ref={matchField} className="min-w-0">
            <StudioSelect label="Match permissions" value={mode} options={{ all: 'All selected', any: 'Any selected' }}
              onChange={value => { if (value === 'all' || value === 'any') { setMode(value); setLoaded(ATLAS_PAGE_SIZE); } }} />
          </div>
          {!historical && <StudioSelect label="Bot manageability" value={placement} options={placements}
            onChange={value => { if (Object.hasOwn(placements, value)) { setPlacement(value as AtlasPlacement); setLoaded(ATLAS_PAGE_SIZE); } }} />}
        </div>
        {(selected.length > 0 || mode !== 'all' || placement !== 'all') && <div className="flex flex-wrap gap-2" role="group" aria-label="Selected permissions">
          {selected.map(key => {
            const label = labels.get(key) ?? 'Unavailable permission';
            return <Button key={key} variant="outline" size="sm" type="button" aria-label={'Remove ' + label} onClick={() => {
              matchField.current?.querySelector('button')?.focus();
              setSelected(before => before.filter(value => value !== key));
              setLoaded(ATLAS_PAGE_SIZE);
            }}>{label} <span aria-hidden="true">×</span></Button>;
          })}
          <Button type="button" variant="ghost" size="sm" onClick={() => {
            matchField.current?.querySelector('button')?.focus();
            setSelected([]); setMode('all'); setPlacement('all'); setLoaded(ATLAS_PAGE_SIZE);
          }}>Clear atlas filters</Button>
        </div>}
        {selected.length > 0 && <div className="space-y-2">
          {unavailableSelection && <p className="text-sm text-muted-foreground">A selected permission is no longer listed. Remove it to continue.</p>}
          <p role="status" className="text-sm tabular-nums text-muted-foreground">{matches.length} {matches.length === 1 ? 'role' : 'roles'} match</p>
          {matches.length === 0 ? <p className="text-sm">No matching direct grants. Try fewer permissions or change matching options.</p>
            : <ul aria-label="Matching roles" className="divide-y divide-border rounded-md border">
              {matches.slice(0, loaded).map(({ role, matched }) => <li key={role.id} className="grid min-w-0 gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div className="min-w-0 space-y-1">
                  <p className="break-words text-sm font-medium">{role.name} <span className="text-xs text-muted-foreground">(position {role.position})</span></p>
                  <p className="break-words text-sm text-muted-foreground">{matched.map(key => labels.get(key)).join(', ')}</p>
                  {(role.hasAdministrator || !historical) && <div className="flex flex-wrap gap-1.5">
                    {role.hasAdministrator && <Badge variant="outline">Administrator</Badge>}
                    {!historical && <Badge variant="secondary">{placementLabels[role.manageability]}</Badge>}
                  </div>}
                </div>
                {!historical && onReviewRoleAudit && <Button type="button" size="sm" variant="outline"
                  aria-label={'Review direct changes for ' + role.name} onClick={() => onReviewRoleAudit(role.id)}>Review direct changes</Button>}
              </li>)}
            </ul>}
          {loaded < matches.length && <Button type="button" variant="outline" size="sm"
            onClick={() => setLoaded(previous => previous + ATLAS_PAGE_SIZE)}>Show more roles</Button>}
        </div>}
      </>}
    </section>
  </details>;
}
