import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { NetworkLink } from '../../shared/network-console';
import type { NetworkRoleChange, NetworkRoleMapping, NetworkRolePreviewResult, NetworkRoleSyncResult } from '../../shared/network-role-sync';
import { SearchableOptionPicker } from './DiscordRolePicker';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { NetworkRoleRulesRehearsal } from './NetworkRoleRulesRehearsal';


type RoleChoice = { id: string; name: string };
type RoleChoices = { source: RoleChoice[]; target: RoleChoice[] | null };

function RoleSelect({ label, id, choices, value, onChange }: { label: string; id: string; choices: RoleChoice[]; value: string; onChange: (value: string) => void }) {
  const [query, setQuery] = useState('');
  const search = query.toLowerCase().trim().replace(/^@/, '');
  const counts = new Map<string, number>();
  for (const { name } of choices) counts.set(name, (counts.get(name) ?? 0) + 1);
  const displayed = choices.filter(choice => choice.id === value || choice.name.toLowerCase().includes(search));
  return <div className="min-w-0 space-y-1.5">
    <Label htmlFor={id}>{label}</Label>
    <Input type="search" aria-label={'Search ' + label.toLowerCase() + 's'} placeholder="Search by role name" value={query} onChange={event => setQuery(event.target.value)} />
    <select id={id} title={label} className="h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-xs" value={value} onChange={event => onChange(event.target.value)}>
      <option value="" disabled>Choose a role</option>
      {displayed.map(({ id: roleId, name }) => <option key={roleId} value={roleId}>{name}{(counts.get(name) ?? 0) > 1 ? ' (' + roleId.slice(-6) + ')' : ''}</option>)}
    </select>
    {!displayed.length && <p role="status" className="text-xs text-muted-foreground">No matching roles.</p>}
  </div>;
}

const results: Record<NetworkRoleSyncResult, string> = {
  already_has_role: 'This member already has the target role.',
  applied: 'Discord added the target role.',
  rejected: 'No role was added. Check both memberships, ownership, and the target role permissions.',
  uncertain: 'Discord did not confirm the change. Check the member in Discord before trying again.',
  limited: 'This check is paused because another attempt is pending or the server reached its hourly limit.',
};
const previews: Record<NetworkRolePreviewResult, string> = {
  would_add: 'This member qualifies for the target role. Apply the role to run the checks again and add it.',
  already_has_role: 'This member already has the target role.',
  rejected: 'Could not verify both memberships, ownership, and the target role permissions.',
};

export default function NetworkRoleSync({ guildId, csrfToken, links, serverNames = {} }: {
  guildId: string; csrfToken: string | null; links: NetworkLink[]; serverNames?: Readonly<Record<string,string>>;
}) {
  const endpoint = `/api/guilds/${encodeURIComponent(guildId)}/network/role-sync`;
  const [mappings, setMappings] = useState<NetworkRoleMapping[] | null>(null);
  const [connection, setConnection] = useState('');
  const [sourceRoleId, setSourceRoleId] = useState('');
  const [targetRoleId, setTargetRoleId] = useState('');
  const [roleLookup, setRoleLookup] = useState<{ connection: string; choices?: RoleChoices; error?: string } | null>(null);
  const [lookupRetry, setLookupRetry] = useState(0);
  const [members, setMembers] = useState<Record<string, string>>({});
  const [memberPreviews, setMemberPreviews] = useState<Record<string, NetworkRolePreviewResult | undefined>>({});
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

  useEffect(() => {
    if (!connection) return;
    const [ownerGuildId, peerGuildId] = connection.split(':');
    const url = endpoint + '?' + new URLSearchParams({ view: 'roles', ownerGuildId, peerGuildId });
    const abort = new AbortController();
    void fetch(url, { signal: abort.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load Discord roles.');
      if (!abort.signal.aborted) setRoleLookup({ connection, choices: data as RoleChoices });
    }).catch((cause: unknown) => {
      if (!abort.signal.aborted) setRoleLookup({ connection, error: cause instanceof Error ? cause.message : 'Could not load Discord roles.' });
    });
    return () => abort.abort();
  }, [connection, endpoint, lookupRetry]);

  const lookup = roleLookup?.connection === connection ? roleLookup : null;
  const choices = lookup?.choices;
  const selectedSource = choices?.source.some(role => role.id === sourceRoleId);
  const selectedTarget = choices?.target ? choices.target.some(role => role.id === targetRoleId) : /^\d{17,20}$/.test(targetRoleId);
  const selectedLink = links.find(link => link.ownerGuildId + ':' + link.peerGuildId === connection && link.state === 'active');

  async function act(change: NetworkRoleChange) {
    if (working || !csrfToken) return;
    setWorking(true);
    setStatus(null);
    if (change.action === 'preview' || change.action === 'sync') {
      setMemberPreviews(previous => ({ ...previous, [change.mappingId]: undefined }));
    }
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: {
        'content-type': 'application/json', 'x-csrf-token': csrfToken,
      }, body: JSON.stringify(change) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update role mappings.');
      if (change.action === 'preview') {
        setMemberPreviews(previous => ({ ...previous, [change.mappingId]: data.outcome as NetworkRolePreviewResult }));
      } else if (change.action === 'sync') {
        const outcome = data.outcome as NetworkRoleSyncResult;
        const msg = results[outcome] ?? 'No confirmed result.';
        setStatus({ text: msg });
        if (outcome === 'applied' || outcome === 'already_has_role') toast.success(msg);
        else toast.error(msg);
      } else {
        setMappings(data.mappings);
        if (change.action === 'propose') {
          setSourceRoleId('');
          setTargetRoleId('');
          toast.success('Role mapping proposed.');
        } else if (change.action === 'approve') {
          toast.success('Role mapping approved.');
        } else {
          toast.success('Role mapping removed.');
        }
      }
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not update role mappings.';
      setStatus({ text: msg, error: true });
      toast.error(msg);
    } finally {
      setWorking(false);
    }
  }

  const serverChoices = links.map((entry) => {
    const key = `${entry.ownerGuildId}:${entry.peerGuildId}`;
    const other = entry.ownerGuildId === guildId ? entry.peerGuildId : entry.ownerGuildId;
    return { id: key, name: serverNames[other] ?? `${entry.networkName} (${other})` };
  });

  const blocked = working || !csrfToken;
  return <section className="space-y-4 rounded-xl border p-4 sm:p-5" aria-busy={working}>
    <header><h2 className="font-semibold">Role sync</h2><p className="text-sm text-muted-foreground">Approve a one-way mapping, then add the target role to an eligible member on request. No roles are removed.</p></header>
    {status && <div role={status.error ? 'alert' : 'status'}><p className={status.error ? 'text-sm text-destructive' : 'text-sm'}>{status.text}</p>
      {status.error && <Button variant="outline" onClick={() => { setStatus(null); setRetry(retry + 1); }}>Refresh mappings</Button>}
    </div>}
    {!mappings && !status && <p className="text-sm text-muted-foreground">Loading mappings…</p>}
    {mappings && <>
      <form className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(event) => {
        event.preventDefault();
        const link = links.find((entry) => `${entry.ownerGuildId}:${entry.peerGuildId}` === connection);
        if (link && selectedSource && selectedTarget) void act({ action: 'propose', ownerGuildId: link.ownerGuildId, peerGuildId: link.peerGuildId, sourceRoleId, targetRoleId });
      }}>
        <SearchableOptionPicker
          id="role-sync-peer"
          label="Target server"
          placeholder="Select connected server"
          searchPlaceholder="Search connected servers..."
          choices={serverChoices}
          value={connection}
          onChange={next => { setConnection(next); setSourceRoleId(''); setTargetRoleId(''); }}
        />
        {connection && !lookup && <p className="text-sm text-muted-foreground" role="status">Loading verified roles...</p>}
        {lookup?.error && <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{lookup.error}</p>
          <Button type="button" variant="outline" onClick={() => { setRoleLookup(null); setLookupRetry(retry => retry + 1); }}>Retry role lookup</Button></div>}
        {choices && <RoleSelect key={connection + '-source'} label="Source role" id="source-role-id" choices={choices.source} value={sourceRoleId} onChange={setSourceRoleId} />}
        {choices?.target && <RoleSelect key={connection + '-target'} label="Target role" id="target-role-id" choices={choices.target} value={targetRoleId} onChange={setTargetRoleId} />}
        {choices && !choices.target && <div className="space-y-1.5">
          <Label htmlFor="target-role-id">Target role ID</Label><Input id="target-role-id" value={targetRoleId} onChange={event => setTargetRoleId(event.target.value)}
            inputMode="numeric" pattern="[0-9]{17,20}" maxLength={20} required aria-describedby="target-role-help" />
          <p id="target-role-help" className="text-xs text-muted-foreground">Intendant could not verify that you own the target server. Get the role ID from its owner, who must still approve this mapping.</p>
        </div>}
        <Button className="justify-self-start" type="submit" disabled={blocked || !selectedSource || !selectedTarget}>Propose mapping</Button>
      </form>
      {choices?.target && selectedLink &&
        <NetworkRoleRulesRehearsal key={connection + ':' + lookupRetry + ':' + mappings.filter(mapping => mapping.approved).map(mapping => mapping.id).join(',')} guildId={guildId}
          targetId={selectedLink.ownerGuildId === guildId ? selectedLink.peerGuildId : selectedLink.ownerGuildId}
          source={choices.source} target={choices.target} mappings={mappings} csrfToken={csrfToken}
          draftEndpoint={endpoint + '?' + new URLSearchParams({ view: 'rule-draft', ownerGuildId: selectedLink.ownerGuildId, peerGuildId: selectedLink.peerGuildId })} />}
      {mappings.length === 0 && <p className="text-sm text-muted-foreground">No role mappings.</p>}
      {mappings.map((mapping) => {
        const incoming = mapping.targetGuildId === guildId;
        const memberInputId = 'role-sync-member-' + mapping.id;
        const memberPreview = memberPreviews[mapping.id];
        return <article className="space-y-2 rounded-xl border p-3" key={mapping.id}>
          <p className="font-medium">{incoming ? 'Incoming mapping' : 'Outgoing mapping'} <span className="text-sm font-normal text-muted-foreground">· {mapping.approved ? 'Approved' : 'Awaiting target approval'}</span></p>
          <p className="break-words text-sm text-muted-foreground">{serverNames[mapping.sourceGuildId] ?? mapping.sourceGuildId} / {mapping.sourceRoleId} → {serverNames[mapping.targetGuildId] ?? mapping.targetGuildId} / {mapping.targetRoleId}</p>
          <div className="flex flex-wrap gap-2">
            {incoming && !mapping.approved && <Button disabled={blocked} onClick={() => void act({ action: 'approve', mappingId: mapping.id })}>Approve mapping</Button>}
            <Button disabled={blocked} variant="outline" onClick={() => void act({ action: 'remove', mappingId: mapping.id })}>{incoming && !mapping.approved ? 'Decline' : 'Remove mapping'}</Button>
          </div>
          {incoming && mapping.approved && <form className="space-y-2" onSubmit={(event) => {
            event.preventDefault();
            void act({ action: 'preview', mappingId: mapping.id, memberId: members[mapping.id] ?? '' });
          }}>
            <Label htmlFor={memberInputId}>Member ID</Label>
            <div className="flex flex-wrap items-center gap-2"><Input className="max-w-xs" id={memberInputId} required inputMode="numeric" pattern="[0-9]{17,20}" maxLength={20}
              value={members[mapping.id] ?? ''} disabled={working} onChange={event => {
                setMembers({ ...members, [mapping.id]: event.target.value });
                setMemberPreviews(previous => ({ ...previous, [mapping.id]: undefined }));
              }} />
              <Button type="submit" disabled={blocked}>Preview role sync</Button>
              {memberPreview === 'would_add' && <Button type="button" variant="outline" disabled={blocked}
                onClick={() => void act({ action: 'sync', mappingId: mapping.id, memberId: members[mapping.id] ?? '' })}>Apply role</Button>}
            </div>
            {memberPreview && <p className="text-sm text-muted-foreground" role="status">{previews[memberPreview]}</p>}
          </form>}
        </article>;
      })}
    </>}
  </section>;
}
