import { useEffect, useId, useState } from 'react';
import { statsDayMs, type CommunityStatsResponse, type StatsModule } from '../../shared/community-stats';
import type { CommunityStatsClient } from '@/lib/community-stats-client';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

interface StatsProps { guildId: string; client: CommunityStatsClient }

const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

function StatsChart({ title, rows, membership = false }: {
  title: string; rows: Array<{ date: number; value: number | null; coverage: number }>; membership?: boolean;
}) {
  const max = Math.max(1, ...rows.map(({ value }) => value ?? 0));
  return <Card>
    <CardHeader>
      <CardTitle>{title}</CardTitle>
      <CardDescription>{membership ? 'Observed counts. Membership coverage is unknown.' : 'Totals from recorded minutes. Partial days may undercount.'}</CardDescription>
    </CardHeader>
    <CardContent>
      <ul className="flex max-h-72 flex-col gap-2 overflow-auto">
        {rows.map(({ date, value, coverage }) => <li key={date} className="grid min-w-0 grid-cols-[4rem_1fr_auto] items-center gap-2 text-sm">
          <span>{dateLabel.format(date)}</span>
          <div aria-hidden="true" className="h-2 rounded bg-muted">
            {value !== null && <div className="h-full rounded bg-foreground" style={{ width: `${value / max * 100}%` }} />}
          </div>
          <span className="text-right tabular-nums">
            {value === null ? 'Unobserved' : number.format(value)}
            {!membership && value !== null && <span className="block text-xs text-muted-foreground">{coverage.toLocaleString()} min observed</span>}
          </span>
        </li>)}
      </ul>
    </CardContent>
  </Card>;
}

function StatsCharts({ stats }: { stats: CommunityStatsResponse }) {
  const dates = Array.from({ length: Math.ceil((stats.until - Math.floor(stats.from / statsDayMs) * statsDayMs) / statsDayMs) },
    (_, index) => (Math.floor(stats.from / statsDayMs) + index) * statsDayMs);
  const rows = (source: Array<{ bucket_start: number; value: number; coverage: number }>) => {
    const totals = new Map<number, { value: number; coverage: number }>();
    for (const bucket of source) {
      const date = Math.floor(bucket.bucket_start / statsDayMs) * statsDayMs;
      const existing = totals.get(date) ?? { value: 0, coverage: 0 };
      totals.set(date, { value: existing.value + bucket.value, coverage: existing.coverage + bucket.coverage });
    }
    return dates.map((date) => ({ date, value: totals.get(date)?.value ?? null, coverage: totals.get(date)?.coverage ?? 0 }));
  };
  return <section aria-label="Observations by UTC day" className="grid gap-4 lg:grid-cols-2">
    <StatsChart title="Joins by UTC day" membership rows={rows(stats.buckets.filter((bucket) => bucket.joins > 0)
      .map((bucket) => ({ ...bucket, value: bucket.joins, coverage: 0 })))} />
    <StatsChart title="Leaves by UTC day" membership rows={rows(stats.buckets.filter((bucket) => bucket.leaves > 0)
      .map((bucket) => ({ ...bucket, value: bucket.leaves, coverage: 0 })))} />
    <StatsChart title="Messages by UTC day" rows={rows(stats.activity.messages.map((bucket) => ({ ...bucket, value: bucket.total, coverage: bucket.covered_minutes })))} />
    <StatsChart title="Voice minutes by UTC day" rows={rows(stats.activity.voice.map((bucket) => ({ ...bucket, value: bucket.total / 60_000, coverage: bucket.covered_minutes })))} />
  </section>;
}

export function CommunityStatsView(props: StatsProps) {
  return <CommunityStatsWorkspace key={props.guildId} {...props} />;
}

function CommunityStatsWorkspace({ guildId, client }: StatsProps) {
  const prefix = useId();
  const [days, setDays] = useState(7);
  const [revision, refresh] = useState(0);
  const [loaded, setLoaded] = useState<{ days: number; revision: number; stats?: CommunityStatsResponse; error?: string }>();
  const [exclusions, setExclusions] = useState<string>();
  const [confirmation, setConfirmation] = useState('');
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState('');
  useEffect(() => {
    let active = true;
    void client.read(guildId, days).then(
      (stats) => { if (active) setLoaded({ days, revision, stats }); },
      (error: unknown) => { if (active) setLoaded({ days, revision, error: error instanceof Error ? error.message : 'Statistics unavailable.' }); },
    );
    return () => { active = false; };
  }, [guildId, client, days, revision]);
  const current = loaded?.days === days && loaded.revision === revision ? loaded : undefined;
  const stats = current?.stats;

  async function update(action: () => Promise<void>, onSuccess?: () => void) {
    setWorking(true);
    setActionError('');
    try {
      await action();
      onSuccess?.();
      refresh((prior) => prior + 1);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The update failed.');
    } finally { setWorking(false); }
  }

  const metrics: Array<{ kind: StatsModule; label: string; enabled: boolean }> = stats ? [
    { kind: 'membership', label: 'Membership', enabled: stats.collectingSince !== null },
    { kind: 'messages', label: 'Messages', enabled: stats.activity.messagesSince !== null },
    { kind: 'voice', label: 'Voice', enabled: stats.activity.voiceSince !== null },
  ] : [];

  return <section className="flex flex-col gap-4">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-xl font-semibold">Stats</h1><p className="text-sm text-muted-foreground">Private server observations for the server owner.</p></div>
      <div className="flex flex-wrap gap-2" aria-label="Date range">
        {[1, 7, 30].map((value) => <Button key={value} variant={value === days ? 'secondary' : 'outline'}
          aria-pressed={value === days} size="sm" disabled={working} onClick={() => setDays(value)}>{value === 1 ? '24 hours' : `${value} days`}</Button>)}
        <Button variant="outline" size="sm" disabled={working} onClick={() => refresh((prior) => prior + 1)}>Refresh</Button>
      </div>
    </header>
    {current?.error && <Alert variant="destructive"><AlertDescription>{current.error}</AlertDescription></Alert>}
    {actionError && <Alert variant="destructive"><AlertDescription>{actionError}</AlertDescription></Alert>}
    {!current && <div role="status" aria-label="Loading statistics" className="grid gap-3 sm:grid-cols-2">
      <Skeleton className="h-32" /><Skeleton className="h-32" />
    </div>}
    {stats && <>
      <Card>
        <CardHeader>
          <CardTitle>Collection</CardTitle>
          <CardDescription>{stats.intakeEnabled ? 'Event intake is enabled for this server.' : 'Collection awaits event intake being enabled for this server.'}
            {' '}Aggregate history is available for up to 90 days.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1 text-sm text-muted-foreground">
            <p>{stats.lastMembershipObservation === null ? 'No recent membership receipt.' :
              `Last membership observation ${new Date(stats.lastMembershipObservation).toLocaleString()}.`}</p>
            <p>{stats.activity.lastReceivedAt === null ? 'No activity batches received.' :
              `Last activity batch received ${new Date(stats.activity.lastReceivedAt).toLocaleString()}.`}</p>
          </div>
          {metrics.map(({ kind, label, enabled }) => <div key={kind} className="flex items-center justify-between gap-2">
            <Label htmlFor={`${prefix}-${kind}`}>Collect {label.toLowerCase()} stats</Label>
            <Switch id={`${prefix}-${kind}`} checked={enabled} disabled={working}
              onCheckedChange={(checked) => void update(() => client.setEnabled(guildId, kind, checked))} />
          </div>)}
          <p className="text-sm text-muted-foreground">Each enabled message or voice metric can record one aggregate update per observed minute. Missing minutes stay unobserved.</p>
          <form className="flex flex-col items-start gap-2" onSubmit={(event) => {
            event.preventDefault();
            const value = exclusions ?? stats.activity.excludedChannels.join('\n');
            void update(() => client.setExclusions(guildId, value.split(/\s+/).filter(Boolean)), () => setExclusions(undefined));
          }}>
            <Label htmlFor={`${prefix}-excluded`}>Excluded channel IDs</Label>
            <Textarea id={`${prefix}-excluded`} aria-describedby={`${prefix}-excluded-help`}
              value={exclusions ?? stats.activity.excludedChannels.join('\n')} onChange={(event) => setExclusions(event.target.value)} />
            <p id={`${prefix}-excluded-help`} className="text-sm text-muted-foreground">Up to 50 IDs, one per line. Applies to new message and voice observations.</p>
            <Button type="submit" variant="outline" disabled={working || exclusions === undefined}>Save exclusions</Button>
          </form>
        </CardContent>
      </Card>
      <StatsCharts stats={stats} />
      <Card>
        <CardHeader><CardTitle>Delete stored statistics</CardTitle>
          <CardDescription>Stops private collection and removes this server’s stored observations. Type the server ID to confirm.</CardDescription></CardHeader>
        <CardContent className="flex flex-col items-start gap-2">
          <p className="break-all font-mono text-sm">{guildId}</p>
          <Label htmlFor={`${prefix}-purge`}>Confirm server ID</Label>
          <Input id={`${prefix}-purge`} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          <Button variant="destructive" disabled={working || confirmation !== guildId}
            onClick={() => void update(() => client.purge(guildId), () => { setConfirmation(''); setExclusions(undefined); })}>Delete statistics</Button>
        </CardContent>
      </Card>
    </>}
  </section>;
}
