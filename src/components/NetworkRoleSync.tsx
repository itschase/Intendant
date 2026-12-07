import { useEffect, useState } from 'react';
import type { NetworkLink } from '../../shared/network-console';
import type { NetworkRoleChange, NetworkRoleMapping, NetworkRoleSyncResult } from '../../shared/network-role-sync';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

const results: Record<NetworkRoleSyncResult, string> = {
  already_has_role: 'This member already has the target role.',
  applied: 'Discord added the target role.',
  rejected: 'No role was added. Check both memberships, ownership, and the target role permissions.',
  uncertain: 'Discord did not confirm the change. Check the member in Discord before trying again.',
  limited: 'This check is paused because another attempt is pending or the server reached its hourly limit.',
};

export default function NetworkRoleSync({ guildId, csrfToken, links }: {
  guildId: string; csrfToken: string | null; links: NetworkLink[];
}) {
  const endpoint = `/api/guilds/${encodeURIComponent(guildId)}/network/role-sync`;
  const [mappings, setMappings] = useState<NetworkRoleMapping[] | null>(null);
  const [connection, setConnection] = useState('');
  const [sourceRoleId, setSourceRoleId] = useState('');
  const [targetRoleId, setTargetRoleId] = useState('');
  const [members, setMembers] = useState<Record<string, string>>({});
  const [working, setWorking] = useState(false);
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    fetch(endpoint, { signal: abort.signal }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load role mappings.');
      if (!abort.signal.aborted) setMappings(data.mappings);
    }).catch((cause: Error) => {
      if (!abort.signal.aborted) setStatus({ text: cause.message, error: true });
    });
    return () => abort.abort();
  }, [endpoint, retry]);

  async function act(change: NetworkRoleChange) {
    if (working || !csrfToken) return;
    setWorking(true);
    setStatus(null);
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: {
        'content-type': 'application/json', 'x-csrf-token': csrfToken,
      }, body: JSON.stringify(change) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update role mappings.');
      if (change.action === 'sync') {
        const outcome = data.outcome as NetworkRoleSyncResult;
        setStatus({ text: results[outcome] ?? 'No confirmed result.' });
      } else {
        setMappings(data.mappings);
        if (change.action === 'propose') {
          setSourceRoleId('');
          setTargetRoleId('');
        }
      }
    } catch (cause) {
      setStatus({ text: cause instanceof Error ? cause.message : 'Could not update role mappings.', error: true });
    } finally {
      setWorking(false);
    }
  }

  const blocked = working || !csrfToken;
  return <section className="space-y-4 rounded-xl border p-4 sm:p-5" aria-busy={working}>
    <header><h2 className="font-semibold">Role sync</h2><p className="text-sm text-muted-foreground">Approve a one-way mapping, then add the target role to an eligible member on request. No roles are removed.</p></header>
    {status && <div role={status.error ? 'alert' : 'status'}><p className={status.error ? 'text-sm text-destructive' : 'text-sm'}>{status.text}</p>
      {status.error && <Button variant="outline" onClick={() => { setStatus(null); setRetry(retry + 1); }}>Refresh mappings</Button>}
    </div>}
    {!mappings && !status && <p className="text-sm text-muted-foreground">Loading mappings…</p>}
    {mappings && <>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(event) => {
        event.preventDefault();
        const link = links.find((entry) => `${entry.ownerGuildId}:${entry.peerGuildId}` === connection);
        if (link) void act({ action: 'propose', ownerGuildId: link.ownerGuildId, peerGuildId: link.peerGuildId, sourceRoleId, targetRoleId });
      }}>
        <div className="space-y-2"><Label htmlFor="role-sync-peer">Target server</Label>
          <Select value={connection} onValueChange={setConnection}>
            <SelectTrigger id="role-sync-peer"><SelectValue placeholder="Select connected server" /></SelectTrigger>
            <SelectContent>{links.map((entry) => {
              const key = `${entry.ownerGuildId}:${entry.peerGuildId}`;
              const other = entry.ownerGuildId === guildId ? entry.peerGuildId : entry.ownerGuildId;
              return <SelectItem key={key} value={key}>{entry.networkName} · {other}</SelectItem>;
            })}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2"><Label htmlFor="source-role-id">Source role ID</Label><Input id="source-role-id" value={sourceRoleId} onChange={(event) => setSourceRoleId(event.target.value)} inputMode="numeric" pattern="[0-9]{17,20}" maxLength={20} required /></div>
        <div className="space-y-2"><Label htmlFor="target-role-id">Target role ID</Label><Input id="target-role-id" value={targetRoleId} onChange={(event) => setTargetRoleId(event.target.value)} inputMode="numeric" pattern="[0-9]{17,20}" maxLength={20} required /></div>
        <Button className="justify-self-start" type="submit" disabled={blocked || !connection}>Propose mapping</Button>
      </form>
      {mappings.length === 0 && <p className="text-sm text-muted-foreground">No role mappings.</p>}
      {mappings.map((mapping) => {
        const incoming = mapping.targetGuildId === guildId;
        const memberInputId = 'role-sync-member-' + mapping.id;
        return <article className="space-y-2 rounded-xl border p-3" key={mapping.id}>
          <p className="font-medium">{incoming ? 'Incoming mapping' : 'Outgoing mapping'} <span className="text-sm font-normal text-muted-foreground">· {mapping.approved ? 'Approved' : 'Awaiting target approval'}</span></p>
          <p className="break-words text-sm text-muted-foreground">{mapping.sourceGuildId} / {mapping.sourceRoleId} → {mapping.targetGuildId} / {mapping.targetRoleId}</p>
          <div className="flex flex-wrap gap-2">
            {incoming && !mapping.approved && <Button disabled={blocked} onClick={() => void act({ action: 'approve', mappingId: mapping.id })}>Approve mapping</Button>}
            <Button disabled={blocked} variant="outline" onClick={() => void act({ action: 'remove', mappingId: mapping.id })}>{incoming && !mapping.approved ? 'Decline' : 'Remove mapping'}</Button>
          </div>
          {incoming && mapping.approved && <form className="space-y-2" onSubmit={(event) => {
            event.preventDefault();
            void act({ action: 'sync', mappingId: mapping.id, memberId: members[mapping.id] ?? '' });
          }}>
            <Label htmlFor={memberInputId}>Member ID</Label>
            <div className="flex flex-wrap items-center gap-2"><Input className="max-w-xs" id={memberInputId} required inputMode="numeric" pattern="[0-9]{17,20}" maxLength={20}
              value={members[mapping.id] ?? ''} onChange={(event) => setMembers({ ...members, [mapping.id]: event.target.value })} />
              <Button type="submit" disabled={blocked}>Check and sync role</Button>
            </div>
          </form>}
        </article>;
      })}
    </>}
  </section>;
}
