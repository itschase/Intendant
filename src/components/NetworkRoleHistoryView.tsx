import { useEffect, useId, useRef, useState } from 'react';
import { networkRoleHistoryLimit, type NetworkRoleHistory, type NetworkRoleHistoryStatus } from '../../shared/network-role-sync';
import { formatLocalTime } from '@/lib/audit-format';
import { StatusBadge, type StatusTone } from './StatusBadge';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';
import { StudioSelect } from './ui/studio-select';

const result: Record<NetworkRoleHistoryStatus, { label: string; tone: StatusTone; note: string }> = {
  applied: { label: 'Completed', tone: 'success', note: 'The target role was added or already present.' },
  pending: { label: 'Pending', tone: 'unknown', note: 'No final result was recorded.' },
  rejected: { label: 'No role added', tone: 'unknown', note: 'The check or role add did not pass.' },
  uncertain: { label: 'Unconfirmed', tone: 'warning', note: 'Check the member in Discord before trying again.' },
};
type Filter = NetworkRoleHistoryStatus | 'all';
type Load = { history?: NetworkRoleHistory; error?: string; busy: boolean };

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;
}

function isHistory(value: unknown): value is NetworkRoleHistory {
  if (!value || typeof value !== 'object') return false;
  const { checkedAt, checks } = value as Record<string, unknown>;
  return isTimestamp(checkedAt) && Array.isArray(checks) && checks.length <= networkRoleHistoryLimit &&
    checks.every(row => row && typeof row === 'object' && isTimestamp(row.startedAt) && Object.hasOwn(result, row.status));
}

export function NetworkRoleHistoryView({ guildId, fixture }: { guildId: string; fixture: boolean }) {
  return <GuildRoleHistory key={guildId + ':' + fixture} guildId={guildId} fixture={fixture} />;
}

function GuildRoleHistory({ guildId, fixture }: { guildId: string; fixture: boolean }) {
  const title = useId();
  const [filter, setFilter] = useState<Filter>('all');
  const [state, setState] = useState<Load>({ busy: false });
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => () => inFlight.current?.abort(), []);

  async function load() {
    if (fixture || inFlight.current) return;
    const request = new AbortController();
    inFlight.current = request;
    setState(current => ({ busy: true, history: current.history }));
    try {
      const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/network/role-sync?view=recent-checks',
        { method: 'GET', credentials: 'same-origin', signal: request.signal });
      if (request.signal.aborted) return;
      if (response.redirected || [401, 403, 404, 410].includes(response.status)) {
        setFilter('all');
        setState({ busy: false, error: response.redirected || response.status === 401
          ? 'Sign in again to review role checks.'
          : 'Only the current destination server owner can review these checks.' });
        return;
      }
      const value: unknown = response.ok ? await response.json().catch(() => null) : null;
      if (request.signal.aborted) return;
      if (isHistory(value)) setState({ busy: false, history: value });
      else failRefresh();
    } catch {
      if (!request.signal.aborted) failRefresh();
    } finally {
      if (inFlight.current === request) inFlight.current = null;
    }
  }

  function failRefresh() {
    setState(current => ({
      busy: false,
      history: current.history,
      error: current.history ? 'Refresh failed. Showing the last loaded checks.' : 'Could not load recent role checks.',
    }));
  }

  const history = state.history;
  const visible = history?.checks.filter(row => filter === 'all' || row.status === filter) ?? [];
  return <section className="space-y-3 rounded-xl border p-4 sm:p-5" aria-labelledby={title} aria-busy={state.busy && !history}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 id={title} className="text-balance font-semibold">Recent role checks</h2>
        <p className="text-pretty text-sm text-muted-foreground">Up to {networkRoleHistoryLimit} recorded role checks for this server in the last 24 hours.</p>
      </div>
      {fixture ? <p className="text-xs text-muted-foreground">Not loaded in preview.</p> :
        <Button type="button" variant="outline" size="sm" disabled={state.busy} onClick={() => void load()}>
          {state.busy ? (history ? 'Refreshing checks' : 'Loading checks') : state.error ? 'Retry checks' : history ? 'Refresh checks' : 'Load recent checks'}
        </Button>}
    </div>
    {state.busy && !history && <Skeleton className="h-20 w-full" />}
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    {history && <>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <p className="text-xs tabular-nums text-muted-foreground">Last loaded <time dateTime={new Date(history.checkedAt).toISOString()}>
          {formatLocalTime(new Date(history.checkedAt).toISOString())}</time></p>
        {history.checks.length > 0 && <StudioSelect label="Filter role checks" value={filter} className="w-full sm:w-48"
          options={[{ value: 'all', label: 'All outcomes' }, ...Object.entries(result).map(([value, entry]) => ({ value, label: entry.label }))]}
          onChange={value => setFilter(value as Filter)} />}
      </div>
      {visible.length ? <ol aria-label="Recorded role checks" className="divide-y divide-border">
        {visible.map((row, index) => {
          const date = new Date(row.startedAt).toISOString();
          const status = result[row.status];
          return <li key={row.startedAt + ':' + row.status + ':' + index} className="grid gap-1 py-2 sm:grid-cols-[minmax(10rem,auto)_1fr] sm:gap-x-3">
            <div>
              <StatusBadge tone={status.tone} label={status.label} />
            </div>
            <div className="min-w-0">
              <time className="text-xs tabular-nums text-muted-foreground" dateTime={date}>{formatLocalTime(date)}</time>
              <p className="text-sm">{status.note}</p>
            </div>
          </li>;
        })}
      </ol> : <p role="status" className="text-sm text-muted-foreground">{history.checks.length
        ? 'No loaded checks match that outcome.' : 'No recent checks were recorded for this server.'}</p>}
    </>}
  </section>;
}
