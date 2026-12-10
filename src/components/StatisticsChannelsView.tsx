import { useEffect, useId, useState } from 'react';
import { toast } from 'sonner';
import { counterIntervalMax, counterIntervalMin, statsCounterTemplateMax, type CounterPreview, type StatsCounterBinding } from '../../shared/community-stats';
import type { CommunityStatsClient } from '@/lib/community-stats-client';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

interface Props { guildId: string; client: CommunityStatsClient }

export function StatisticsChannelsView(props: Props) {
  return <CounterWorkspace key={props.guildId} {...props} />;
}

function CounterWorkspace({ guildId, client }: Props) {
  const uid = useId();
  const [revision, refresh] = useState(0);
  const [saved, setSaved] = useState<{ revision: number; bindings?: StatsCounterBinding[]; error?: string }>();
  const [channel, setChannel] = useState<string>();
  const [name, setName] = useState<string>();
  const [preview, setPreview] = useState<CounterPreview>();
  const [working, setWorking] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [scheduling, setScheduling] = useState<string>();
  const [interval, setInterval] = useState('60');
  const [detaching, setDetaching] = useState<string>();
  useEffect(() => {
    let active = true;
    void client.readCounters(guildId).then(
      (bindings) => { if (active) setSaved({ bindings, revision }); },
      (failure: unknown) => { if (active) setSaved({ revision, error: failure instanceof Error ? failure.message : 'Could not load the counter.' }); },
    );
    return () => { active = false; };
  }, [client, guildId, revision]);

  const current = saved?.revision === revision ? saved : undefined;
  const channelId = channel ?? '';
  const template = name ?? 'Members (approx.): {count}';

  async function submit(dryRun: boolean) {
    setWorking(true);
    setStatus('');
    setError('');
    try {
      if (dryRun) setPreview(await client.previewCounter(guildId, channelId.trim(), template));
      else if (preview) {
        await client.applyCounter(guildId, template, preview);
        const msg = preview.currentName === preview.proposedName ? 'Counter saved. The channel name already matches.' : 'Counter saved and renamed.';
        setStatus(msg);
        toast.success(msg);
        refresh((prior) => prior + 1);
      }
    } catch (failure) {
      const msg = failure instanceof Error ? failure.message : 'Counter action failed.';
      setError(msg);
      toast.error(msg);
      if (!dryRun) refresh((prior) => prior + 1);
    } finally {
      if (!dryRun) setPreview(undefined);
      setWorking(false);
    }
  }

  async function detach(id: string) {
    setWorking(true); setStatus(''); setError('');
    try {
      await client.detachCounter(guildId, id);
      if (channelId === id) { setChannel(undefined); setName(undefined); setPreview(undefined); }
      setDetaching(undefined);
      setStatus('Counter removed. The Discord channel is unchanged.');
      toast.success('Counter removed.');
      refresh(prior => prior + 1);
    } catch (failure) {
      const msg = failure instanceof Error ? failure.message : 'Could not remove the counter.';
      setError(msg);
      toast.error(msg);
    } finally { setWorking(false); }
  }

  async function schedule(id: string, minutes: number | null) {
    setWorking(true); setStatus(''); setError('');
    try {
      await client.scheduleCounter(guildId, id, minutes);
      setScheduling(undefined);
      const msg = minutes === null ? 'Automatic refresh turned off. The Discord name is unchanged.' :
        'Refresh schedule saved. No rename was sent.';
      setStatus(msg);
      toast.success(msg);
      refresh(value => value + 1);
    } catch (failure) {
      const msg = failure instanceof Error ? failure.message : 'Could not save the schedule.';
      setError(msg);
      toast.error(msg);
    } finally { setWorking(false); }
  }

  return <section className="flex flex-col gap-4">
    <header><h1 className="text-xl font-semibold">Statistics Channels</h1>
      <p className="text-sm text-muted-foreground">Show Discord’s approximate member count in a dedicated public voice channel.</p></header>
    {current?.error && <Alert variant="destructive"><AlertDescription>{current.error}</AlertDescription></Alert>}
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {status && <p role="status" className="text-sm">{status}</p>}
    {!current && <div role="status" aria-label="Loading Statistics Channels"><Skeleton className="h-40" /></div>}
    {current?.error && <Button className="self-start" variant="outline" onClick={() => refresh((prior) => prior + 1)}>Retry</Button>}
    {current && !current.error && <Card>
      <CardHeader>
        <CardTitle>Counter configuration</CardTitle>
        <CardDescription>Create the channel in Discord with View Channel allowed and Connect denied for @everyone, with no other overrides. Preview and confirm the first name, then optionally set a refresh schedule.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {Boolean(current.bindings?.length) && <ul aria-label="Saved statistics channels" className="grid gap-3">
          {current.bindings?.map(binding => <li key={binding.channelId} className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="min-w-0 break-words text-sm">
              <p className="font-medium">{binding.expectedName}</p>
              <p className="break-all font-mono text-xs text-muted-foreground">{binding.channelId}</p>
              {binding.refreshIntervalMinutes && <p className="text-muted-foreground">
                {binding.refreshDueAt && binding.refreshAvailable ? 'Refreshes every ' + binding.refreshIntervalMinutes + ' minutes' :
                  binding.refreshDueAt ? 'Refresh saved, delivery paused' : 'Automatic refresh paused'}
              </p>}
              {binding.refreshError && <p className="text-muted-foreground">{binding.refreshError}</p>}
              {binding.outcome !== 'ready' && <p className="text-muted-foreground">Last rename unconfirmed. Preview the live channel before trying again.</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={working} onClick={() => {
                setChannel(binding.channelId); setName(binding.template); setPreview(undefined); setDetaching(undefined);
              }}>Edit</Button>
              <Button size="sm" variant="outline" disabled={working} onClick={() => {
                setScheduling(scheduling === binding.channelId ? undefined : binding.channelId);
                setInterval(String(binding.refreshIntervalMinutes ?? 60)); setDetaching(undefined);
              }}>Automatic refresh</Button>
              {detaching === binding.channelId ? <>
                <Button size="sm" variant="destructive" disabled={working} onClick={() => void detach(binding.channelId)}>Remove binding</Button>
                <Button size="sm" variant="ghost" disabled={working} onClick={() => setDetaching(undefined)}>Cancel</Button>
              </> : <Button size="sm" variant="ghost" disabled={working} onClick={() => setDetaching(binding.channelId)}>Remove</Button>}
            </div>
            {scheduling === binding.channelId && <div className="flex w-full flex-wrap items-end gap-2">
              <label className="grid gap-1 text-sm">Refresh interval (minutes)
                <Input type="number" min={counterIntervalMin} max={counterIntervalMax} step={1} value={interval}
                  disabled={working} onChange={event => setInterval(event.target.value)} />
              </label>
              <Button size="sm" disabled={working || binding.outcome !== 'ready' || !Number.isInteger(Number(interval)) ||
                Number(interval) < counterIntervalMin || Number(interval) > counterIntervalMax}
                onClick={() => void schedule(binding.channelId, Number(interval))}>Save schedule</Button>
              {!!binding.refreshIntervalMinutes && <Button size="sm" variant="outline" disabled={working}
                onClick={() => void schedule(binding.channelId, null)}>Turn off refresh</Button>}
            </div>}
          </li>)}
        </ul>}
        {channel && <Button className="self-start" size="sm" variant="ghost" disabled={working}
          onClick={() => { setChannel(undefined); setName(undefined); setPreview(undefined); }}>Set up another channel</Button>}
        <form className="flex flex-col items-start gap-3" onSubmit={(event) => { event.preventDefault(); setPreview(undefined); void submit(true); }}>
          <div className="flex w-full flex-col gap-2 sm:max-w-md">
            <Label htmlFor={`${uid}-channel`}>Channel ID</Label>
            <Input id={`${uid}-channel`} value={channelId} inputMode="numeric" pattern="[0-9]{17,20}" required disabled={working}
              onChange={(event) => { setChannel(event.target.value); setPreview(undefined); }} />
            <Label htmlFor={`${uid}-template`}>Channel name template</Label>
            <div className="flex flex-wrap gap-1.5" aria-label="Name examples">
              {[
                ['Members', 'Members (approx.): {count}'],
                ['Online', 'Online (approx.): {online}'],
                ['Boosts', 'Boosts: {boosts}'],
              ].map(([label, example]) => <Button key={label} size="sm" variant="outline" type="button" disabled={working}
                onClick={() => { setName(example); setPreview(undefined); }}>{label}</Button>)}
            </div>
            <Input id={`${uid}-template`} value={template} maxLength={statsCounterTemplateMax} required disabled={working}
              aria-describedby={`${uid}-help`} onChange={(event) => { setName(event.target.value); setPreview(undefined); }} />
            <p id={`${uid}-help`} className="text-sm text-muted-foreground">Use {'{count}'} for members, {'{online}'} for online members, or {'{boosts}'} for boosts. You can combine them. Each channel has its own ten-minute rename cooldown.</p>
          </div>
          <Button type="submit" variant="outline" disabled={working}>Preview rename</Button>
        </form>
        {preview && <div className="flex flex-col items-start gap-2">
          <dl className="grid gap-1 break-words text-sm">
            <dt className="text-muted-foreground">Current Discord name</dt><dd>{preview.currentName}</dd>
            <dt className="text-muted-foreground">Proposed Discord name</dt><dd>{preview.proposedName}</dd>
          </dl>
          <Button disabled={working} onClick={() => void submit(false)}>{preview.currentName === preview.proposedName ? 'Save counter' : 'Confirm rename'}</Button>
        </div>}
      </CardContent>
    </Card>}
  </section>;
}