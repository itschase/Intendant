import { useRef, useState } from 'react';
import type { DeliveryDiagnosticPublication } from '../../shared/delivery-diagnostics';
import { STUDIO_RECORD_ID } from '../../shared/studio-receipts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StatusBadge } from './StatusBadge';

type Category = 'verify' | 'fix' | 'receipt' | 'closed';
type Scope = 'all' | 'live' | 'test';
type Filter = 'all' | Category | 'reviewed';
type Outcome = {
  category: Category;
  label: string;
  tone: 'success' | 'unknown' | 'warning' | 'danger';
  next?: string;
};

const filters: [Filter, string][] = [
  ['all', 'All outcomes'],
  ['verify', 'Verify first'],
  ['fix', 'Blocked or failed'],
  ['receipt', 'Receipts'],
  ['closed', 'Closed'],
  ['reviewed', 'Reviewed here'],
];
const scopes: [Scope, string][] = [['all', 'All sends'], ['live', 'Live publishes'], ['test', 'Test sends']];
const validId = (value: string | null) => typeof value === 'string' && /^\d{17,20}$/.test(value);

function outcome(record: DeliveryDiagnosticPublication): Outcome {
  switch (record.status) {
    case 'sent': case 'edited':
      return validId(record.threadId ?? record.channelId) && validId(record.discordMessageId)
        ? { category: 'receipt', label: record.isTest ? 'Test receipt' : 'Discord receipt', tone: 'success' }
        : { category: 'verify', label: 'Receipt unavailable', tone: 'unknown', next: 'Find the message in Discord before taking any send action.' };
    case 'pending': case 'ambiguous':
      return { category: 'verify', label: 'Delivery unconfirmed', tone: 'unknown', next: 'Do not send again. Check the Discord destination first.' };
    case 'blocked_permissions':
      return { category: 'fix', label: 'Permission blocked', tone: 'danger', next: 'Check who can send to the destination before preparing another attempt.' };
    case 'rate_limited':
      return { category: 'fix', label: 'Rate limited', tone: 'warning', next: 'Check the recorded failure and wait for Discord to allow sends again.' };
    case 'failed':
      return { category: 'fix', label: 'Failed', tone: 'danger', next: 'Review the recorded failure before preparing another attempt.' };
    case 'deleted':
      return { category: 'closed', label: 'Deleted', tone: 'unknown' };
    default:
      return { category: 'verify', label: 'Unverified', tone: 'unknown', next: 'Do not send again until the original outcome is known.' };
  }
}

export function StudioDeliveryTriage({ guildId, records, sentPath }: {
  guildId: string;
  records: readonly DeliveryDiagnosticPublication[];
  sentPath: string;
}) {
  const [scope, setScope] = useState<Scope>('all');
  const [filter, setFilter] = useState<Filter>('all');
  const [reviewed, setReviewed] = useState<ReadonlySet<string>>(() => new Set());
  const resultStatus = useRef<HTMLParagraphElement>(null);
  const entries = records.filter(record => scope === 'all' || record.isTest === (scope === 'test'))
    .map((record, index) => ({ record, key: STUDIO_RECORD_ID.test(record.id) ? record.id : 'unknown-' + index, outcome: outcome(record) }));
  function matches(entry: typeof entries[number], value: Filter) {
    if (value === 'all') return true;
    if (value === 'reviewed') return reviewed.has(entry.key);
    if (value === 'verify' || value === 'fix') return entry.outcome.category === value && !reviewed.has(entry.key);
    return entry.outcome.category === value;
  }
  const visible = entries.filter(entry => matches(entry, filter));
  function setReview(key: string) {
    setReviewed(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    // The row may disappear under a follow-up filter; keep the keyboard in this list.
    if (filter === 'verify' || filter === 'fix' || filter === 'reviewed') resultStatus.current?.focus();
  }

  return <section aria-labelledby="delivery-triage" className="min-w-0 space-y-3 border-t border-border pt-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 id="delivery-triage" className="text-balance text-sm font-medium">Studio delivery review</h3>
      <a className="text-xs underline underline-offset-4" href={sentPath}>Open Studio Sent</a>
    </div>
    {!records.length ? <p className="text-xs text-muted-foreground">No Studio attempts in the recent activity checked.</p> : <>
      <div role="group" aria-label="Send type" className="flex flex-wrap gap-1.5">
        {scopes.map(([value, label]) => <Button key={value} type="button" size="sm" variant={scope === value ? 'secondary' : 'ghost'}
          aria-pressed={scope === value} onClick={() => setScope(value)}>{label}</Button>)}
      </div>
      <div role="group" aria-label="Delivery outcome" className="flex flex-wrap gap-1.5">
        {filters.map(([value, label]) => <Button key={value} type="button" size="sm" variant={filter === value ? 'secondary' : 'outline'}
          aria-pressed={filter === value} onClick={() => setFilter(value)}>
          {label} <span className="tabular-nums text-muted-foreground">{entries.filter(entry => matches(entry, value)).length}</span>
        </Button>)}
      </div>
      <p role="status" ref={resultStatus} tabIndex={-1} className="text-pretty text-xs text-muted-foreground">
        Showing {visible.length} of {records.length} recent attempts. Review marks apply to this check only.
      </p>
      {visible.length ? <ul className="grid gap-2 lg:grid-cols-2" aria-label="Recent Studio outcomes">
        {visible.map(({ record, key, outcome: result }) => {
          const reviewedHere = reviewed.has(key);
          const target = record.threadId ?? record.channelId;
          const destination = validId(guildId) && validId(target) ? 'https://discord.com/channels/' + guildId + '/' + target : null;
          return <li key={key} className="min-w-0 space-y-2 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="break-all text-sm font-medium">{record.channelName ? '#' + record.channelName : 'Discord destination'}</span>
              <StatusBadge label={result.label} tone={result.tone} />
              <Badge variant="outline">{record.isTest ? 'Test send' : 'Live publish'}</Badge>
              {reviewedHere && <Badge variant="outline">Reviewed here</Badge>}
            </div>
            {Number.isFinite(Date.parse(record.createdAt)) && <time dateTime={record.createdAt} className="block text-xs text-muted-foreground">
              {new Date(record.createdAt).toLocaleString()}
            </time>}
            {result.next && <p className="text-pretty text-xs text-muted-foreground">{result.next}</p>}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {result.category === 'receipt' && destination && <a className="text-xs underline underline-offset-4" target="_blank" rel="noreferrer"
                href={destination + '/' + record.discordMessageId}>Open Discord receipt</a>}
              {(result.category === 'verify' || result.category === 'fix') && destination &&
                <a className="text-xs underline underline-offset-4" target="_blank" rel="noreferrer" href={destination}>Check Discord destination</a>}
              {STUDIO_RECORD_ID.test(record.id) && <a className="text-xs underline underline-offset-4"
                href={sentPath + '#studio-record=' + record.id}>Find this record in Studio</a>}
              {(result.category === 'verify' || result.category === 'fix') && STUDIO_RECORD_ID.test(record.id) &&
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs"
                  onClick={() => setReview(key)}>{reviewedHere ? 'Undo review mark' : 'Mark reviewed here'}</Button>}
            </div>
          </li>;
        })}
      </ul> : <div className="flex flex-wrap items-center gap-2">
        <p className="text-pretty text-sm text-muted-foreground">No recent attempts match these filters.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => {
          setScope('all');
          setFilter('all');
          resultStatus.current?.focus();
        }}>Clear filters</Button>
      </div>}
    </>}
  </section>;
}
