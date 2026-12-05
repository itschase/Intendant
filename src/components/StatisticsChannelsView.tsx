import { useEffect, useId, useState } from 'react';
import type { CounterPreview, StatsCounterBinding } from '../../shared/community-stats';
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
  const [saved, setSaved] = useState<{ revision: number; binding?: StatsCounterBinding | null; error?: string }>();
  const [channel, setChannel] = useState<string>();
  const [name, setName] = useState<string>();
  const [preview, setPreview] = useState<CounterPreview>();
  const [working, setWorking] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void client.readCounter(guildId).then(
      (binding) => { if (active) setSaved({ binding, revision }); },
      (failure: unknown) => { if (active) setSaved({ revision, error: failure instanceof Error ? failure.message : 'Could not load the counter.' }); },
    );
    return () => { active = false; };
  }, [client, guildId, revision]);

  const current = saved?.revision === revision ? saved : undefined;
  const channelId = channel ?? current?.binding?.channelId ?? '';
  const template = name ?? current?.binding?.template ?? 'Members (approx.): {count}';

  async function submit(dryRun: boolean) {
    setWorking(true);
    setStatus('');
    setError('');
    try {
      if (dryRun) setPreview(await client.previewCounter(guildId, channelId.trim(), template));
      else if (preview) {
        await client.applyCounter(guildId, template, preview);
        setStatus(preview.currentName === preview.proposedName ? 'Counter saved. The channel name already matches.' : 'Counter saved and renamed.');
        refresh((prior) => prior + 1);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Counter action failed.');
      if (!dryRun) refresh((prior) => prior + 1);
    } finally {
      if (!dryRun) setPreview(undefined);
      setWorking(false);
    }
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
        <CardTitle>Member count channel</CardTitle>
        <CardDescription>Create the channel in Discord with View Channel allowed and Connect denied for @everyone, with no other overrides. Use the preview to apply each update.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {current.binding && <p className="break-words text-sm">
          Saved name: <strong>{current.binding.expectedName}</strong>
          {current.binding.outcome !== 'ready' && ' · Last rename unconfirmed. Preview the live channel before trying again.'}
        </p>}
        <form className="flex flex-col items-start gap-3" onSubmit={(event) => { event.preventDefault(); setPreview(undefined); void submit(true); }}>
          <div className="flex w-full flex-col gap-2 sm:max-w-md">
            <Label htmlFor={`${uid}-channel`}>Channel ID</Label>
            <Input id={`${uid}-channel`} value={channelId} inputMode="numeric" pattern="[0-9]{17,20}" required disabled={working}
              onChange={(event) => { setChannel(event.target.value); setPreview(undefined); }} />
            <Label htmlFor={`${uid}-template`}>Channel name template</Label>
            <Input id={`${uid}-template`} value={template} maxLength={76} required disabled={working}
              aria-describedby={`${uid}-help`} onChange={(event) => { setName(event.target.value); setPreview(undefined); }} />
            <p id={`${uid}-help`} className="text-sm text-muted-foreground">Include {'{count}'} once. Channel renames are limited to one attempt every ten minutes.</p>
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