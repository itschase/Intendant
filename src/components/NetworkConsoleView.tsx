import { useEffect, useState, type FormEvent } from 'react';
import type { NetworkChange, NetworkWorkspace } from '../../shared/network-console';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Skeleton } from './ui/skeleton';
import { Switch } from './ui/switch';
import NetworkRoleSync from './NetworkRoleSync';

type Props = { guildId: string; csrfToken: string | null; fixture?: boolean };

function NetworkConsole({ guildId, csrfToken, fixture }: Props) {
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
  useEffect(() => {
    if (fixture) return;
    const request = new AbortController();
    fetch(endpoint, { signal: request.signal })
      .then(async (response) => {
        const result = await response.json();
        if (request.signal.aborted) return;
        if (!response.ok) throw new Error(result.error || 'Could not load your network.');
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
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify(input),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update your network.');
      setWorkspace(result);
      if (input.action === 'invite') setTarget('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update your network.');
    } finally {
      setWorking(false);
    }
  }

  const form = (event: FormEvent<HTMLFormElement>, change: NetworkChange) => {
    event.preventDefault();
    void apply(change);
  };
  const blocked = fixture || working || !csrfToken;
  const activeLinks = workspace?.links.filter((link) => link.state === 'active') ?? [];
  return <div className="space-y-6" aria-busy={working || (!fixture && !workspace && !error)}>
    <header><h1 className="text-2xl font-semibold tracking-tight">Server Network</h1>
      <p className="text-sm text-muted-foreground">Connect servers with approval from each owner.</p></header>
    {fixture ? <p className="text-sm text-muted-foreground">Preview</p> : null}
    {error && <div className="space-y-2" role="alert">
      <p className="text-sm text-destructive">{error}</p>
      <Button variant="outline" disabled={working} onClick={() => { setError(''); setRetry(retry + 1); }}>Refresh connections</Button>
    </div>}
    {!fixture && !error && !workspace && <Skeleton className="h-48 w-full" />}
    {workspace && <>
      <section className="space-y-4 rounded-xl border p-4 sm:p-5">
        <h2 className="font-semibold">Your network</h2>
        <form className="space-y-2" onSubmit={(event) => form(event, { action: 'save', name })}>
          <Label htmlFor="network-name">Network name</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="network-name" className="w-full max-w-xs" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
            <Button type="submit" disabled={blocked || !name.trim() || workspace.ownedName === name.trim()}>{workspace.ownedName ? 'Save name' : 'Create network'}</Button>
          </div>
        </form>
        {workspace.ownedName && <form className="space-y-2" onSubmit={(event) => form(event, { action: 'invite', peerGuildId: target.trim() })}>
          <Label htmlFor="network-peer">Peer server ID</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="network-peer" className="w-full max-w-xs" inputMode="numeric" autoComplete="off" maxLength={20} required pattern="[0-9]{17,20}" value={target} onChange={(event) => setTarget(event.target.value)} />
            <Button type="submit" variant="outline" disabled={blocked || !target.trim() || target === guildId}>Request connection</Button>
          </div>
        </form>}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Connections</h2>
        {workspace.links.length === 0 && <p className="text-sm text-muted-foreground">No connected servers or pending requests.</p>}
        {workspace.links.map((link) => {
          const outbound = link.ownerGuildId === guildId;
          const otherGuildId = outbound ? link.peerGuildId : link.ownerGuildId;
          const direction = outbound ? 'outbound' : 'inbound';
          const details = { direction, otherGuildId } as const;
          const id = `directory-${direction}-${otherGuildId}`;
          return <article key={id} className="space-y-3 rounded-xl border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div><h3 className="font-medium">{outbound ? 'Peer server' : link.networkName}</h3><p className="text-sm text-muted-foreground">Server {otherGuildId}</p></div>
              <p className="text-sm text-muted-foreground">{link.state === 'pending' ? (outbound ? 'Awaiting peer approval' : 'Incoming request') : link.state === 'active' ? 'Connected' : 'Paused'}</p>
            </div>
            {link.state === 'active' && <div className="flex flex-wrap items-center gap-2">
              <Switch id={id} disabled={blocked} checked={link.ownDirectory} onCheckedChange={(enabled) => void apply({ ...details, action: 'directory', enabled })} />
              <Label htmlFor={id}>{outbound ? 'Allow peer in directory' : 'List this server in the network directory'}</Label>
              <span className="text-xs text-muted-foreground">{link.mutualDirectory ? 'Visible to opted-in peers' : link.ownDirectory ? 'Awaiting other owner' : 'Private'}</span>
            </div>}
            <div className="flex flex-wrap gap-2">
              {link.state === 'pending' && !outbound && <Button disabled={blocked} onClick={() => void apply({ ...details, action: 'accept' })}>Accept</Button>}
              {link.state === 'active' && <Button variant="outline" disabled={blocked} onClick={() => void apply({ ...details, action: 'pause' })}>Pause</Button>}
              {link.state === 'paused' && outbound && <Button variant="outline" disabled={blocked} onClick={() => void apply({ ...details, action: 'resume' })}>Request resumption</Button>}
              <Button variant="outline" disabled={blocked} onClick={() => void apply({ ...details, action: 'disconnect' })}>
                {link.state === 'pending' ? (outbound ? 'Cancel request' : 'Decline') : 'Disconnect'}
              </Button>
            </div>
          </article>;
        })}
      </section>
      {!fixture && activeLinks.length > 0 && <NetworkRoleSync guildId={guildId} csrfToken={csrfToken}
        key={activeLinks.map((link) => link.ownerGuildId + ':' + link.peerGuildId).join(',')} links={activeLinks} />}
      {workspace.directories.length > 0 && <section className="space-y-3">
        <h2 className="font-semibold">Network directories</h2>
        {workspace.directories.map((directory) => <article key={directory.ownerGuildId} className="rounded-xl border p-4">
          <h3 className="mb-2 font-medium">{directory.ownerGuildId === guildId ? workspace.ownedName : workspace.links.find((link) => link.ownerGuildId === directory.ownerGuildId)?.networkName}</h3>
          <ul className="space-y-1">{directory.members.map((member) => <li key={member.guildId}>{member.label}</li>)}</ul>
        </article>)}
      </section>}
    </>}
  </div>;
}

export default function NetworkConsoleView(props: Props) {
  return <NetworkConsole key={`${props.guildId}:${Boolean(props.fixture)}`} {...props} />;
}
