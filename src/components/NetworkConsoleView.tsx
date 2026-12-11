import { useEffect, useState, type FormEvent } from 'react';
import type { NetworkChange, NetworkWorkspace } from '../../shared/network-console';
import type { GuildSummary } from '../../shared/types';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Skeleton } from './ui/skeleton';
import { Switch } from './ui/switch';
import NetworkRoleSync from './NetworkRoleSync';
import { NetworkRoleHistoryView } from './NetworkRoleHistoryView';
import { NetworkProfilesView } from './NetworkProfilesView';
import { NetworkTopologyView } from './NetworkTopologyView';
import { NetworkEventLogging } from './NetworkEventLogging';
import { NetworkConnectionPlan } from './NetworkConnectionPlan';
import { connectionPlanKey, hasNetworkAdministrator } from '../lib/network-connection-plan';
import { buildDashboardPath } from '../lib/routing';

type ManagedServer = Pick<GuildSummary, 'id' | 'name' | 'authorityReason' | 'installationStatus'>;
type ConnectionFilter = 'all' | NetworkWorkspace['links'][number]['state'];
type Props = {
  guildId: string;
  csrfToken: string | null;
  accountId?: string;
  fixture?: boolean;
  managedGuilds: readonly ManagedServer[];
  onOpenPeer?: (guildId: string) => void;
};

function NetworkConsole({ guildId, csrfToken, accountId, fixture, managedGuilds, onOpenPeer }: Props) {
  const endpoint = `/api/guilds/${encodeURIComponent(guildId)}/network`;
  const [workspace, setWorkspace] = useState<NetworkWorkspace | null>(() => fixture ? {
    ownedName: 'Community network',
    links: [{
      ownerGuildId: guildId, peerGuildId: '170000000000000001', networkName: 'Community network',
      state: 'pending', ownDirectory: false, mutualDirectory: false,
    }],
    directories: [],
  } : null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [name, setName] = useState(workspace?.ownedName ?? '');
  const [target, setTarget] = useState('');
  const [working, setWorking] = useState(false);
  const [checkMode, setCheckMode] = useState<'connect' | 'invite' | null>(null);
  const [plannedTarget, setPlannedTarget] = useState<string | null>(null);
  const [profilesOpened, setProfilesOpened] = useState(false);
  const [connectionFilter, setConnectionFilter] = useState<ConnectionFilter>('all');
  const [connectionSearch, setConnectionSearch] = useState('');
  const [connectionToOpen, setConnectionToOpen] = useState<{ elementId: string } | null>(null);
  useEffect(() => {
    if (!connectionToOpen) return;
    const details = document.getElementById(connectionToOpen.elementId);
    if (details instanceof HTMLDetailsElement) {
      details.open = true;
      details.querySelector('summary')?.focus();
    } else document.getElementById('network-connection-search')?.focus();
  }, [connectionToOpen]);
  const [health, setHealth] = useState<Record<string, { message: string; at: number }>>({});
  useEffect(() => {
    if (fixture) return;
    const request = new AbortController();
    fetch(endpoint, { signal: request.signal })
      .then(async (response) => {
        const result = await response.json().catch(() => null);
        if (request.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setWorkspace(null);
          setTarget('');
          setCheckMode(null);
          setPlannedTarget(null);
          setHealth({});
        }
        if (!response.ok || !result) throw new Error(result?.error || 'Could not load your network.');
        setWorkspace(result);
        setName(result.ownedName ?? '');
      })
      .catch((cause: Error) => {
        if (!request.signal.aborted) setError(cause.message || 'Could not load your network.');
      });
    return () => request.abort();
  }, [endpoint, fixture, retry]);

  async function apply(input: NetworkChange) {
    if (fixture || working || !csrfToken) return;
    setWorking(true);
    setError('');
    setCheckMode(null);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify(input),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update your network.');
      setWorkspace(result);
      setHealth({});
      if (input.action === 'invite' || input.action === 'connect') setTarget('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update your network.');
    } finally {
      setWorking(false);
    }
  }

  async function checkInstallations(peerGuildId: string, showInConnection = false) {
    if (fixture || working) return;
    setWorking(true);
    setError('');
    if (!showInConnection) setCheckMode(null);
    try {
      const response = await fetch(endpoint + '?verifyPeer=' + encodeURIComponent(peerGuildId));
      const result = await response.json();
      if (!response.ok || result?.ready !== true || (result.mode !== 'connect' && result.mode !== 'invite')) {
        throw new Error(result?.error || 'Could not verify installations.');
      }
      if (showInConnection) {
        setHealth(previous => ({ ...previous, [peerGuildId]: {
          at: Date.now(), message: result.mode === 'connect'
            ? 'Bot Administrator and your Administrator access were verified on both servers.'
            : 'Both installations were verified. Administrator access on both servers was not verified; the existing connection is unchanged.',
        } }));
      } else setCheckMode(result.mode);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not verify installations.';
      if (showInConnection) setHealth(previous => ({ ...previous, [peerGuildId]: { at: Date.now(), message } }));
      else setError(message);
    } finally {
      setWorking(false);
    }
  }

  const form = (event: FormEvent<HTMLFormElement>, change: NetworkChange) => {
    event.preventDefault();
    void apply(change);
  };
  const blocked = fixture || working || !csrfToken;
  const names = new Map(managedGuilds.map(server => [server.id, server]));
  const source = names.get(guildId);
  const ownsSource = source?.authorityReason === 'owner';
  const administersSource = hasNetworkAdministrator(source?.authorityReason);
  const planKey = connectionPlanKey(accountId, guildId, Boolean(fixture));
  const alreadyLinked = new Set(workspace?.links.map(link => link.ownerGuildId === guildId ? link.peerGuildId : link.ownerGuildId));
  const otherManaged = managedGuilds.filter(server => server.id !== guildId && (hasNetworkAdministrator(server.authorityReason) || (ownsSource && server.authorityReason === 'manage_guild')));
  const candidates = otherManaged.filter(server => server.installationStatus === 'installed' && !alreadyLinked.has(server.id))
    .sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const choices = candidates.map(server => ({ id: server.id, name: server.name, detail: server.authorityReason === 'owner' ? 'Owner' : server.authorityReason === 'administrator' ? 'Administrator' : 'Owner approval required' }));
  const selected = candidates.find(server => server.id === target);
  const direct = checkMode ? checkMode === 'connect' : administersSource && hasNetworkAdministrator(selected?.authorityReason);
  const needsPlanCheck = Boolean(selected && plannedTarget === selected.id && !checkMode);
  const links = workspace?.links ?? [];
  const activeLinks = links.filter(link => link.state === 'active');
  const filters = [
    { value: 'all', label: 'All', count: links.length },
    { value: 'active', label: 'Connected', count: activeLinks.length },
    { value: 'pending', label: 'Requests', count: links.filter(link => link.state === 'pending').length },
    { value: 'paused', label: 'Paused', count: links.filter(link => link.state === 'paused').length },
  ] as const;
  const search = connectionSearch.trim().toLowerCase();
  const displayedLinks = links.filter(link => {
    if (connectionFilter !== 'all' && link.state !== connectionFilter) return false;
    const other = link.ownerGuildId === guildId ? link.peerGuildId : link.ownerGuildId;
    return [names.get(other)?.name, other, link.networkName].some(value => value?.toLowerCase().includes(search));
  });
  function focusConnection(id: string, openDetails = true) {
    setConnectionFilter('all');
    setConnectionSearch(id);
    if (!openDetails) {
      document.getElementById('network-connection-search')?.focus();
      return;
    }
    const direction = links.some(link => link.ownerGuildId === guildId && link.peerGuildId === id) ? 'outbound' : 'inbound';
    setConnectionToOpen({ elementId: `network-connection-${direction}-${id}` });
  }
  return <div className="space-y-6" aria-busy={working || (!fixture && !workspace && !error)}>
    <header><h1 className="text-2xl font-semibold tracking-tight">Server Network</h1>
      <p className="text-sm text-muted-foreground">Connect directly when you have Administrator on both servers.</p></header>
    {fixture ? <p className="text-sm text-muted-foreground">Preview</p> : null}
    {error && <div className="space-y-2" role="alert">
      <p className="text-sm text-destructive">{error}</p>
      <Button variant="outline" disabled={working} onClick={() => { setError(''); setRetry(retry + 1); }}>Refresh connections</Button>
    </div>}
    {!fixture && !error && !workspace && <Skeleton className="h-48 w-full" />}
    {workspace && <>
      <NetworkTopologyView guildId={guildId} workspace={workspace} managedGuilds={managedGuilds} onOpenServer={onOpenPeer}
        onManageConnection={focusConnection} />
      <section className="space-y-4 rounded-xl border p-4 sm:p-5">
        <h2 className="font-semibold">Your network</h2>
        <form className="space-y-2" onSubmit={(event) => form(event, { action: 'save', name })}>
          <Label htmlFor="network-name">Network name</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="network-name" className="w-full max-w-xs" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
            <Button type="submit" disabled={blocked || !name.trim() || workspace.ownedName === name.trim()}>{workspace.ownedName ? 'Save name' : 'Create network'}</Button>
          </div>
        </form>
        {workspace.ownedName && <form className="space-y-2" onSubmit={event => {
          event.preventDefault();
          if (selected && !needsPlanCheck) void apply({ action: direct ? 'connect' : 'invite', peerGuildId: selected.id });
        }}>
          <DiscordChannelPicker id="network-server-to-connect" kind="server" label="Server to connect" className="max-w-md"
            choices={choices} value={selected?.id ?? ''} onChange={id => { setTarget(id); setPlannedTarget(null); setCheckMode(null); setError(''); }} disabled={working} />
          {selected && <p className="text-sm text-muted-foreground">{needsPlanCheck ? 'Check installations before connecting this planned server.' : direct
            ? 'You have Administrator on both servers. No request is needed.'
            : 'The other server owner must approve your request.'}</p>}
          {!choices.length && <p className="text-sm text-muted-foreground">{!otherManaged.length
            ? 'No other servers you manage are available.'
            : otherManaged.some(server => server.installationStatus !== 'installed' && !alreadyLinked.has(server.id))
              ? 'Intendant must be installed and verified on another server before you can connect it.'
              : 'Your other installed servers already have a connection or a pending request.'}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="outline" disabled={blocked || !selected || needsPlanCheck}>{direct ? 'Connect servers' : 'Request connection'}</Button>
            {selected && !fixture && <Button type="button" variant="ghost" disabled={working}
              onClick={() => void checkInstallations(selected.id)}>Check installations</Button>}
          </div>
          {selected && checkMode && <p role="status" className="text-sm text-muted-foreground">{checkMode === 'connect'
            ? 'Both installations and your Administrator access are verified.'
            : 'Both installations are verified. The other server owner must approve.'}</p>}
        </form>}
      </section>
      {planKey && source && administersSource && <NetworkConnectionPlan key={planKey} storageKey={planKey} source={source}
        servers={managedGuilds} workspace={workspace} disabled={working}
        onReview={id => {
          if (!candidates.some(candidate => candidate.id === id)) return;
          setTarget(id);
          setPlannedTarget(id);
          setCheckMode(null);
          setError('');
          document.getElementById('network-server-to-connect')?.focus();
        }}
        onConnections={id => focusConnection(id, false)} />}
      {administersSource && <details className="rounded-xl border p-4" onToggle={event => {
        if (event.currentTarget.open) setProfilesOpened(true);
      }}>
        <summary className="cursor-pointer font-semibold">Network and server profiles</summary>
        {profilesOpened && <div className="mt-4">
          <NetworkProfilesView guildId={guildId} csrfToken={csrfToken} accountId={accountId} fixture={fixture} />
        </div>}
      </details>}
      <section aria-labelledby="network-connections" className="space-y-3">
        <h2 id="network-connections" className="font-semibold">Connections</h2>
        {workspace.links.length === 0 && <p className="text-sm text-muted-foreground">No connected servers or pending requests.</p>}
        {links.length > 0 && <>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter connections">
            {filters.map(({ value, label, count }) => (
              <Button key={value} type="button" variant={connectionFilter === value ? 'secondary' : 'ghost'}
                size="sm" aria-pressed={connectionFilter === value} onClick={() => setConnectionFilter(value)}>
                {label} <span className="tabular-nums text-muted-foreground">{count}</span>
              </Button>
            ))}
          </div>
          <div className="space-y-1.5 sm:max-w-sm">
            <Label htmlFor="network-connection-search">Search connections</Label>
            <Input id="network-connection-search" type="search" value={connectionSearch} placeholder="Server name or ID"
              onChange={event => setConnectionSearch(event.target.value)} />
          </div>
          {displayedLinks.length === 0 && <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <p>No matching connections.</p>
            <Button type="button" variant="ghost" size="sm"
              onClick={() => { setConnectionSearch(''); setConnectionFilter('all'); }}>Clear filters</Button>
          </div>}
        </>}
        {displayedLinks.map((link) => {
          const outbound = link.ownerGuildId === guildId;
          const otherGuildId = outbound ? link.peerGuildId : link.ownerGuildId;
          const direction = outbound ? 'outbound' : 'inbound';
          const details = { direction, otherGuildId } as const;
          const id = `directory-${direction}-${otherGuildId}`;
          const peer = names.get(otherGuildId);
          const canVerifyPair = administersSource && hasNetworkAdministrator(peer?.authorityReason);
          const canConnectPending = link.state === 'pending' && canVerifyPair;
          const result = canVerifyPair ? health[otherGuildId] : undefined;
          return <article key={id} className="space-y-3 rounded-xl border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div><h3 className="font-medium">{names.get(otherGuildId)?.name ?? (outbound ? 'Peer server' : link.networkName)}</h3>
                {!names.has(otherGuildId) && <p className="text-sm text-muted-foreground">Server {otherGuildId}</p>}</div>
              <p className="text-sm text-muted-foreground">{link.state === 'pending' ? (canConnectPending ? 'Ready to connect' : outbound ? 'Awaiting peer approval' : 'Incoming request') : link.state === 'active' ? 'Connected' : 'Paused'}</p>
            </div>
            <details id={`network-connection-${direction}-${otherGuildId}`} className="text-sm">
              <summary className="w-fit cursor-pointer font-medium">Connection details</summary>
              <dl className="mt-2 grid gap-3 rounded-lg bg-muted/40 p-3 sm:grid-cols-2">
                <div className="min-w-0"><dt className="font-medium">Network</dt>
                  <dd className="break-words text-muted-foreground">{link.networkName}</dd></div>
                <div><dt className="font-medium">Server ID</dt>
                  <dd className="break-all tabular-nums text-muted-foreground">{otherGuildId}</dd></div>
                <div><dt className="font-medium">Directory</dt>
                  <dd className="text-muted-foreground">{link.state !== 'active' ? 'Not listed. This connection is inactive.'
                    : link.mutualDirectory ? (outbound ? 'The peer server name is shared with opted-in peers.' : 'This server name is shared with opted-in peers.')
                    : link.ownDirectory ? 'Not shared yet. The other owner has not enabled directory sharing.'
                    : 'Not shared. This does not affect the connection.'}</dd></div>
                <div><dt className="font-medium">Role sync</dt>
                  <dd className="text-muted-foreground">{link.state === 'active'
                    ? 'Requires a separate role mapping. Connecting alone does not change roles.'
                    : 'Available after this connection is active.'}</dd></div>
                <div className="space-y-2 sm:col-span-2">
                  <dt className="font-medium">Connection health</dt>
                  <dd className="space-y-2">
                    <p className="text-muted-foreground" role="status">
                      {result?.message ?? (canVerifyPair
                        ? 'Run a fresh check for both servers.'
                        : 'Checking both servers requires Administrator access to the peer.')}
                      {result && <> <time dateTime={new Date(result.at).toISOString()}>{new Date(result.at).toLocaleTimeString()}</time></>}
                    </p>
                    {canVerifyPair && <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" size="sm" variant="outline" disabled={working || fixture}
                        onClick={() => void checkInstallations(otherGuildId, true)}>Check connection health</Button>
                      <a className="text-xs underline" href={buildDashboardPath({ guildId: otherGuildId, tab: 'setup' })}>Open peer Setup</a>
                    </div>}
                  </dd>
                </div>
              </dl>
            </details>
            {link.state === 'active' && ownsSource && <details className="text-sm">
              <summary className="w-fit cursor-pointer text-muted-foreground">Directory sharing (optional)</summary>
              <div className="mt-2 space-y-2 rounded-lg bg-muted/40 p-3">
                <p id={id + '-help'} className="text-muted-foreground">Shares {outbound ? 'the connected server’s' : 'this server’s'} name and ID with other opted-in servers in this network, only if both owners enable it. It doesn’t affect your access or publish anything publicly.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Switch id={id} aria-describedby={id + '-help'} disabled={blocked} checked={link.ownDirectory} onCheckedChange={(enabled) => void apply({ ...details, action: 'directory', enabled })} />
                  <Label htmlFor={id}>{outbound ? 'Share connected server in directory' : 'Share this server in directory'}</Label>
                </div>
              </div>
            </details>}
            <div className="flex flex-wrap gap-2">
              {canConnectPending &&
                <Button disabled={blocked} onClick={() => void apply({ action: 'connect', peerGuildId: otherGuildId })}>Connect now</Button>}
              {link.state === 'pending' && !canConnectPending && !outbound && ownsSource &&
                <Button disabled={blocked} onClick={() => void apply({ ...details, action: 'accept' })}>Approve connection</Button>}
              {link.state === 'active' && ownsSource && <Button variant="outline" disabled={blocked} onClick={() => void apply({ ...details, action: 'pause' })}>Pause</Button>}
              {link.state === 'paused' && outbound && ownsSource && <Button variant="outline" disabled={blocked} onClick={() => void apply({ ...details, action: 'resume' })}>Request resumption</Button>}
              {ownsSource && <Button variant="outline" disabled={blocked} onClick={() => void apply({ ...details, action: 'disconnect' })}>
                {link.state === 'pending' ? (outbound ? 'Cancel request' : 'Decline') : 'Disconnect'}
              </Button>}
            </div>
          </article>;
        })}
      </section>
      {!fixture && ownsSource && activeLinks.length > 0 && <NetworkRoleSync guildId={guildId} csrfToken={csrfToken}
        serverNames={Object.fromEntries(managedGuilds.map(server => [server.id, server.name]))}
        key={activeLinks.map((link) => link.ownerGuildId + ':' + link.peerGuildId).join(',')} links={activeLinks} />}
      {ownsSource && <NetworkRoleHistoryView guildId={guildId} fixture={Boolean(fixture)} />}
      {workspace.directories.length > 0 && <section className="space-y-3">
        <h2 className="font-semibold">Network directories</h2>
        {workspace.directories.map((directory) => <article key={directory.ownerGuildId} className="rounded-xl border p-4">
          <h3 className="mb-2 font-medium">{directory.ownerGuildId === guildId ? workspace.ownedName : workspace.links.find((link) => link.ownerGuildId === directory.ownerGuildId)?.networkName}</h3>
          <ul className="space-y-1">{directory.members.map((member) => <li key={member.guildId}>{member.label}</li>)}</ul>
        </article>)}
      </section>}
      {source && ['owner', 'administrator'].includes(source.authorityReason) && <NetworkEventLogging
        guildId={guildId} csrfToken={csrfToken} fixture={fixture} servers={[
          { id: guildId, name: source.name + ' (this server)' },
          ...otherManaged.filter(server => ['owner', 'administrator'].includes(server.authorityReason)
            && activeLinks.some(link => link.ownerGuildId === server.id || link.peerGuildId === server.id)),
        ]} />}
    </>}
  </div>;
}

export default function NetworkConsoleView(props: Props) {
  return <NetworkConsole key={`${props.accountId}:${props.guildId}:${Boolean(props.fixture)}`} {...props} />;
}
