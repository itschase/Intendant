import { useEffect, useMemo, useRef, useState } from 'react';
import type { GuildSummary, NavTab } from '../../shared/types';
import type { IntendantAdapter } from '@/lib/data-adapter';
import { fleetNeedsAttention, fleetReadFailure, fleetRetryDeadline, FLEET_CHECK_LIMIT, gapLabels, inspectFleetResult, managedFleetServers, remainingFleetSeconds, type FleetObservation } from '@/lib/server-fleet';
import { DiscordChannelPicker } from '@/components/DiscordChannelPicker';
import { ServerRoleDrift } from '@/components/ServerRoleDrift';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';

type Props = {
  guilds: readonly GuildSummary[];
  adapter: Pick<IntendantAdapter, 'getGuildRoles'>;
  onOpenWorkspace: (guildId: string, tab: NavTab) => void;
};

const statusLabel = {
  checking: 'Checking',
  denied: 'Access not verified',
  unavailable: 'Could not check',
  limited: 'Discord rate limit',
  skipped: 'Not checked',
} as const;
const installs = {
  installed: 'Installed', not_installed: 'Not installed', unknown: 'Unverified', unavailable: 'Unavailable',
} as const;
const tallies = (value: boolean | null) => value === true ? 'Granted' : value === false ? 'Missing' : 'Unverified';
function checkedTime(value: string) {
  const date = new Date(value.replace(/ \(simulated\)$/, ''));
  return Number.isFinite(date.valueOf()) ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date) : '';
}

export function ServerFleetCompare({ guilds, adapter, onOpenWorkspace }: Props) {
  const eligible = useMemo(() => managedFleetServers(guilds), [guilds]);
  const eligibleIds = useMemo(() => new Set(eligible.map(guild => guild.id)), [eligible]);
  const availableRef = useRef(eligibleIds);
  useEffect(() => { availableRef.current = eligibleIds; }, [eligibleIds]);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const busyRef = useRef(false);
  const retryRef = useRef(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, FleetObservation>>({});
  const [running, setRunning] = useState(false);
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [message, setMessage] = useState('');
  const selectedIds = selected.filter(id => eligibleIds.has(id));
  const choices = eligible.filter(guild => !selectedIds.includes(guild.id));
  const cards = selectedIds.flatMap(id => {
    const guild = eligible.find(row => row.id === id);
    return guild ? [{ guild, result: results[id] }] : [];
  });
  const checkedForRoleDrift = cards.flatMap(({ guild, result }) => result?.state === 'verified' && result.roleSnapshot
    ? [{ id: guild.id, name: guild.name, snapshot: result.roleSnapshot }] : []);
  const filtered = issuesOnly ? cards.filter(({ result }) => fleetNeedsAttention(result)) : cards;
  const setResult = (id: string, result: FleetObservation) => {
    if (active.current) setResults(previous => ({ ...previous, [id]: result }));
  };

  async function check() {
    if (busyRef.current || !selectedIds.length) return;
    const remaining = remainingFleetSeconds(retryRef.current);
    if (remaining > 0) {
      setMessage('Wait ' + remaining + 's before checking again.');
      return;
    }
    const runIds = selectedIds.slice(0, FLEET_CHECK_LIMIT);
    busyRef.current = true;
    setRunning(true); setMessage(''); setResults({});
    let observed = 0;
    try {
      for (const [index, id] of runIds.entries()) {
        if (!active.current) return;
        if (!availableRef.current.has(id)) continue;
        setResult(id, { state: 'checking' });
        let next: ReturnType<typeof inspectFleetResult> | ReturnType<typeof fleetReadFailure>;
        try { next = inspectFleetResult(await adapter.getGuildRoles(id), id); }
        catch (error) { next = fleetReadFailure(error); }
        if (!active.current) return;
        if (availableRef.current.has(id)) setResult(id, next.observation);
        observed += 1;
        if ('sessionLost' in next && next.sessionLost) {
          setResults({});
          setMessage('Your account could not be verified. Sign in again to compare servers.');
          return;
        }
        if (next.retryDelay) {
          retryRef.current = fleetRetryDeadline(next.retryDelay);
          for (const remaining of runIds.slice(index + 1)) setResult(remaining, { state: 'skipped' });
          setMessage('Discord limited the check. Remaining servers were not checked.');
          return;
        }
      }
      setMessage('Check finished for ' + observed + (observed === 1 ? ' server.' : ' servers.'));
    } finally {
      busyRef.current = false;
      if (active.current) setRunning(false);
    }
  }

  return <section aria-labelledby="fleet-heading" aria-busy={running} className="min-w-0 space-y-4">
    <header>
      <h2 id="fleet-heading" className="text-lg font-semibold">Compare servers</h2>
      <p className="text-sm text-muted-foreground">Compare bot installation, role access, and visible message channels. Checks do not make Discord changes.</p>
    </header>
    <div className="flex flex-wrap items-end gap-3">
      <DiscordChannelPicker kind="server" label="Add server to comparison" className="min-w-48 flex-1" value="" disabled={running || selectedIds.length >= FLEET_CHECK_LIMIT}
        choices={choices} onChange={id => {
          if (!busyRef.current && eligibleIds.has(id) && !selectedIds.includes(id) && selectedIds.length < FLEET_CHECK_LIMIT) {
            setSelected([...selectedIds, id]);
          }
        }} />
      <Button type="button" onClick={() => void check()} disabled={!selectedIds.length || running}>{running ? 'Checking servers' : 'Check selected servers'}</Button>
      {selectedIds.length > 0 && <Button type="button" variant="outline" onClick={() => setIssuesOnly(value => !value)}
        aria-pressed={issuesOnly}>Needs attention only</Button>}
    </div>
    <p className="text-sm tabular-nums text-muted-foreground">{selectedIds.length} of {FLEET_CHECK_LIMIT} selected</p>
    {message && <p role="status" className="text-sm">{message}</p>}
    {!eligible.length && <p className="text-sm text-muted-foreground">No manageable servers are available to compare.</p>}
    {!!filtered.length && <ul aria-label="Server comparison results" className="grid gap-3 lg:grid-cols-2">
      {filtered.map(({ guild, result }) => <li key={guild.id} className="min-w-0 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="min-w-0 break-words font-medium">{guild.name}</h3>
          <Button type="button" size="sm" variant="ghost" disabled={running}
            aria-label={'Remove ' + guild.name + ' from comparison'} onClick={() => {
              setSelected(selectedIds.filter(id => id !== guild.id));
              setResults(previous => {
                const remaining = { ...previous };
                delete remaining[guild.id];
                return remaining;
              });
            }}>Remove</Button>
        </div>
        {result?.state === 'verified'
          ? <FleetEvidence guild={guild} evidence={result} onOpenWorkspace={onOpenWorkspace} />
          : <p className="text-sm text-muted-foreground">{result ? statusLabel[result.state] : 'Not checked'}</p>}
      </li>)}
    </ul>}
    {!running && checkedForRoleDrift.length >= 2 && <ServerRoleDrift choices={checkedForRoleDrift} />}
    {issuesOnly && selectedIds.length > 0 && !filtered.length && <p className="text-sm text-muted-foreground">No gaps in this check.</p>}
  </section>;
}

function FleetEvidence({ guild, evidence, onOpenWorkspace }: {
  guild: GuildSummary; evidence: Extract<FleetObservation, { state: 'verified' }>; onOpenWorkspace: Props['onOpenWorkspace'];
}) {
  const { roles, channels, installation } = evidence;
  const checked = checkedTime(evidence.checkedAt);
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <StatusBadge label={installs[installation]} tone={installation === 'installed' ? 'success' : installation === 'not_installed' ? 'warning' : 'unknown'} />
      <span className="text-sm text-muted-foreground">{evidence.authority} verified{checked ? ' · ' + checked : ''}</span>
    </div>
    <dl className="grid gap-2 text-sm">
      <div><dt className="font-medium">Bot permissions</dt><dd className="text-muted-foreground">
        Manage Roles: {tallies(evidence.manageRoles)} · Administrator: {tallies(evidence.administrator)}
      </dd></div>
      <div><dt className="font-medium">Role access</dt><dd className="text-muted-foreground">
        {roles ? <>{roles.manageable} manageable · {roles.hierarchy} hierarchy-blocked · {roles.managed} integration-managed
          {!!roles.missingPermission && <> · {roles.missingPermission} missing Manage Roles</>}
          {!!roles.unknown && <> · {roles.unknown} unverified</>}</> : 'Unverified'}
      </dd></div>
      <div><dt className="font-medium">Visible message channels</dt><dd className="text-muted-foreground">
        {channels ? channels.checked + ' checked' : 'Unverified'}
        {!!channels?.checked && <ul className="mt-1 flex flex-wrap gap-x-2 gap-y-1" aria-label="Permission gaps">
          {(Object.keys(gapLabels) as Array<keyof typeof gapLabels>).map(key =>
            <li key={key}>{gapLabels[key]}: <span className="tabular-nums">{channels.gaps[key]}</span></li>)}
        </ul>}
      </dd></div>
    </dl>
    <div className="flex flex-wrap gap-2">
      {installation === 'not_installed'
        ? <Button type="button" variant="outline" size="sm" aria-label={'Open Setup for ' + guild.name}
          onClick={() => onOpenWorkspace(guild.id, 'setup')}>Open Setup</Button>
        : <>
          <Button type="button" variant="outline" size="sm" aria-label={'Open Roles for ' + guild.name} onClick={() => onOpenWorkspace(guild.id, 'roles')}>Open Roles</Button>
          <Button type="button" variant="outline" size="sm" aria-label={'Open Channel Directory for ' + guild.name}
            onClick={() => onOpenWorkspace(guild.id, 'channel-directory')}>Open Channels</Button>
        </>}
      <Button type="button" variant="outline" size="sm" aria-label={'Open Diagnostics for ' + guild.name}
        onClick={() => onOpenWorkspace(guild.id, 'issues')}>Open Diagnostics</Button>
    </div>
  </div>;
}
