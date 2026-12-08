import { useId, useMemo, useState } from 'react';
import { DiscordChannelPicker } from '@/components/DiscordChannelPicker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { StudioSelect } from '@/components/ui/studio-select';
import { compareServerRoles, formatRoleDrift, roleDriftLabels, type RoleDriftSnapshot, type RoleDriftState } from '@/lib/server-role-drift';

type Choice = { id: string; name: string; snapshot: RoleDriftSnapshot };
const filters = [
  ['differences', 'Differences'], ['changed', 'Different setup'], ['missing', 'Missing here'], ['extra', 'Only here'],
  ['ambiguous', 'Duplicate names'], ['all', 'All roles'],
] as const;
type Filter = typeof filters[number][0];
const pageSize = 16;

export function ServerRoleDrift({ choices }: { choices: Choice[] }) {
  const id = useId();
  const [referenceId, setReferenceId] = useState('');
  const [comparedId, setComparedId] = useState('');
  const reference = choices.find(server => server.id === referenceId);
  const compared = choices.find(server => server.id === comparedId && server.id !== referenceId);
  const rows = useMemo(() => reference && compared ? compareServerRoles(reference.snapshot, compared.snapshot) : null, [reference, compared]);

  return <details className="min-w-0 rounded-lg border bg-card p-4">
    <summary className="cursor-pointer text-sm font-semibold focus-visible:outline-ring">Compare role settings</summary>
    <section aria-label="Cross-server role settings" className="mt-4 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <DiscordChannelPicker kind="server" label="Reference server" value={reference?.id ?? ''} choices={choices} onChange={value => {
          setReferenceId(value);
          if (comparedId === value) setComparedId('');
        }} />
        <DiscordChannelPicker kind="server" label="Compare with" value={compared?.id ?? ''} choices={choices.filter(server => server.id !== referenceId)}
          onChange={setComparedId} disabled={!reference} />
      </div>
      <p className="text-xs text-muted-foreground">Matches roles by name. Includes direct server permissions and display settings, not channel access or member assignments.</p>
      {reference && compared && rows ? <RoleDriftResults key={reference.id + ':' + compared.id + ':' + reference.snapshot.checkedAt + ':' + compared.snapshot.checkedAt}
        searchId={id} reference={reference.name} compared={compared.name} rows={rows} />
        : <p className="text-sm text-muted-foreground">Choose two checked servers.</p>}
    </section>
  </details>;
}

function RoleDriftResults({ rows, reference, compared, searchId }: {
  rows: ReturnType<typeof compareServerRoles>; reference: string; compared: string; searchId: string;
}) {
  const [filter, setFilter] = useState<Filter>('differences');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(pageSize);
  const counts = rows.reduce((counts, row) => { counts[row.state]++; return counts; },
    { changed: 0, missing: 0, extra: 0, ambiguous: 0, matching: 0 } satisfies Record<RoleDriftState, number>);
  const differenceCount = rows.length - counts.matching;
  const visible = rows.filter(row => (filter === 'all' || (filter === 'differences' ? row.state !== 'matching' : row.state === filter)) &&
    row.label.toLowerCase().includes(query.trim().toLowerCase()));

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2" aria-label="Comparison totals">
      {(['changed', 'missing', 'extra', 'ambiguous', 'matching'] as const).map(state =>
        <Badge key={state} variant="secondary">{roleDriftLabels[state]}: {counts[state]}</Badge>)}
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1"><Label htmlFor={searchId}>Find a role</Label>
        <Input id={searchId} type="search" value={query} onChange={event => { setQuery(event.target.value); setShown(pageSize); }} /></div>
      <StudioSelect label="Show roles" value={filter} options={filters.map(([value, label]) => ({ value, label }))}
        onChange={value => { if (filters.some(([id]) => id === value)) { setFilter(value as Filter); setShown(pageSize); } }} />
    </div>
    <p role="status" className="text-xs text-muted-foreground">{visible.length ? 'Showing ' + Math.min(shown, visible.length) + ' of ' + visible.length : 'No roles match this view.'}</p>
    {!!visible.length && <ul className="divide-y rounded-md border" aria-label="Role setting differences">
      {visible.slice(0, shown).map(row => <li key={row.key} className="min-w-0 px-3 py-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h4 className="min-w-0 break-words text-sm font-medium">{row.label}</h4>
          <Badge variant={row.state === 'matching' ? 'outline' : 'secondary'}>{roleDriftLabels[row.state]}</Badge>
        </div>
        {row.state === 'ambiguous' && <p className="mt-1 break-words text-xs text-muted-foreground">{reference}: {row.baseline.length}; {compared}: {row.compared.length}. No match inferred.</p>}
        {!!row.differences.length && <dl className="mt-2 grid gap-2">
          {row.differences.map(diff => <div key={diff.field} className="min-w-0 rounded-md bg-muted p-2 text-xs">
            <dt className="font-medium">{diff.field}</dt>
            <dd className="mt-1 grid gap-1 break-words text-muted-foreground sm:grid-cols-2">
              <span><span className="font-medium">{reference}:</span> {diff.baseline}</span>
              <span><span className="font-medium">{compared}:</span> {diff.compared}</span>
            </dd>
          </div>)}
        </dl>}
      </li>)}
    </ul>}
    <div className="flex flex-wrap items-center gap-3">
      {shown < visible.length && <Button type="button" size="sm" variant="outline" onClick={() => setShown(value => value + pageSize)}>Show more roles</Button>}
      {differenceCount > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => {
        const text = formatRoleDrift(reference, compared, rows);
        const link = document.createElement('a');
        link.setAttribute('download', 'intendant-role-comparison.txt');
        link.href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(text.replace(/[\p{Cs}]/gu, String.fromCodePoint(65533)));
        link.click();
      }}>Download all differences</Button>}
    </div>
  </div>;
}
