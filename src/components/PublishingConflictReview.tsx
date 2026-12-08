import { useId, useMemo, useState } from 'react';
import type { EmbedsWorkspaceResponse } from '../../shared/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StudioSelect } from '@/components/ui/studio-select';
import { findPublishingConflicts, type ConflictDays, type ConflictMinutes } from '@/lib/publishing-conflicts';

export function PublishingConflictReview({ workspace, now, utc, dateFormat, onReview }: {
  workspace: EmbedsWorkspaceResponse; now: number; utc: boolean; dateFormat: Intl.DateTimeFormat; onReview: (id: string) => void;
}) {
  const id = useId();
  const [days, setDays] = useState<ConflictDays>(7);
  const [minutes, setMinutes] = useState<ConflictMinutes>(15);
  const [limit, setLimit] = useState(12);
  const result = useMemo(() => findPublishingConflicts(workspace, now, days, minutes), [workspace, now, days, minutes]);
  return <section className="space-y-3 rounded-lg border bg-card p-4" aria-labelledby={id}>
    <h2 id={id} className="text-base font-semibold">Schedule conflicts</h2>
    <p className="text-sm text-muted-foreground">Find closely timed posts in the same channel or thread. Uses saved schedules only; no posts are changed.</p>
    {workspace.scheduleDelivery !== 'active' && <p className="text-sm text-muted-foreground">
      This is a plan, not a delivery prediction. Scheduled delivery is not verified as active.
    </p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <StudioSelect label="Look ahead" value={String(days)} options={[7, 14, 30].map(n => ({ value: String(n), label: n + ' days' }))}
        onChange={value => { if (value === '7' || value === '14' || value === '30') { setDays(Number(value) as ConflictDays); setLimit(12); } }} />
      <StudioSelect label="Flag posts within" value={String(minutes)} options={[5, 15, 30].map(n => ({ value: String(n), label: n + ' minutes' }))}
        onChange={value => { if (value === '5' || value === '15' || value === '30') { setMinutes(Number(value) as ConflictMinutes); setLimit(12); } }} />
    </div>
    <p className="text-sm" role="status">{result.groups.length === 0 ? 'No conflicts in this check.' :
      result.groups.length + (result.groups.length === 1 ? ' conflict group.' : ' conflict groups.')} Checked {result.checked} saved {result.checked === 1 ? 'schedule' : 'schedules'}.</p>
    {result.omitted > 0 && <p className="text-sm text-muted-foreground">{result.omitted} additional schedules were not included. Try a shorter range.</p>}
    <ul className="space-y-2" aria-label="Conflicting schedules">
      {result.groups.slice(0, limit).map(group => <li key={group.key} className="min-w-0 rounded-md border p-3">
        <h3 className="break-words text-sm font-medium">#{group.destination}{group.isThread ? ' / Thread' : ''}</h3>
        <ol className="mt-1 max-h-64 divide-y overflow-y-auto">
          {group.occurrences.map(row => <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={row.id + ':' + row.at}>
            <div className="min-w-0">
              <p className="break-words text-sm">{row.title}</p>
              <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                <time dateTime={new Date(row.at).toISOString()}>{dateFormat.format(row.at)}{utc ? ' UTC' : ''}</time>
                {row.isRepeat && <Badge variant="outline">Projected repeat</Badge>}
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" aria-label={'Review schedule: ' + row.title}
              onClick={() => onReview(row.id)}>Review schedule</Button>
          </li>)}
        </ol>
      </li>)}
    </ul>
    {limit < result.groups.length && <Button type="button" size="sm" variant="outline" onClick={() => setLimit(n => n + 12)}>Show more conflict groups</Button>}
  </section>;
}
