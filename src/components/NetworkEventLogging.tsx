import { useEffect, useState } from 'react';
import { isNetworkLogKind, networkLogKinds, networkLogLabels, type NetworkLogKind, type NetworkLogSetting } from '../../shared/network-event-logging';
import { DiscordChannelPicker, type DiscordChannelChoice } from './DiscordChannelPicker';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { toast } from 'sonner';

type ServerChoice = { id: string; name: string };
type Setting = NetworkLogSetting;
type Props = { guildId: string; csrfToken: string | null; fixture?: boolean; servers: ServerChoice[] };

const outcomes = {
  sent: 'Sent', blocked: 'Blocked: check the destination and bot permissions',
  failed: 'Discord rejected the post', unconfirmed: 'Delivery unconfirmed; not retried', rate_limited: 'Discord rate limit; not retried',
} as const;

async function readResult(response: Response) {
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || 'Unable to load or save logging settings.');
  return result;
}

export function NetworkEventLogging({ guildId, csrfToken, fixture, servers }: Props) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<Setting[] | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [channelRetry, setChannelRetry] = useState(0);
  const [kind, setKind] = useState<NetworkLogKind>('member_join');
  const [server, setServer] = useState(guildId);
  const [channel, setChannel] = useState('');
  const [channelResult, setChannelResult] = useState<{ endpoint: string; choices: DiscordChannelChoice[]; error: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const endpoint = '/api/guilds/' + encodeURIComponent(guildId) + '/network/logging';
  const current = settings?.find(row => row.kind === kind);
  const serverKnown = servers.some(option => option.id === server);
  const loaded = settings !== null;
  const channelEndpoint = endpoint + '?destination=' + encodeURIComponent(server);
  const currentChannels = channelResult?.endpoint === channelEndpoint ? channelResult : null;
  const waitingChannels = serverKnown && currentChannels === null;
  const choices = currentChannels?.choices ?? [];
  const channelError = currentChannels?.error ?? '';

  useEffect(() => {
    if (!open || fixture) return;
    const ctrl = new AbortController();
    fetch(endpoint, { signal: ctrl.signal }).then(readResult).then(result => {
      if (ctrl.signal.aborted) return;
      const rows = result.settings as Setting[];
      setSettings(rows);
      const row = rows.find(entry => entry.kind === 'member_join');
      setServer(row?.targetGuildId ?? guildId);
      setChannel(row?.channelId ?? '');
      setKind('member_join');
    }).catch(cause => { if (!ctrl.signal.aborted) setError(cause.message); });
    return () => ctrl.abort();
  }, [endpoint, guildId, fixture, open, retry]);

  useEffect(() => {
    if (!open || fixture || !loaded || !serverKnown) return;
    const ctrl = new AbortController();
    fetch(channelEndpoint, { signal: ctrl.signal })
      .then(readResult).then(result => {
        if (!ctrl.signal.aborted) setChannelResult({ endpoint: channelEndpoint, choices: result.channels, error: '' });
      })
      .catch(cause => {
        if (!ctrl.signal.aborted) setChannelResult({ endpoint: channelEndpoint, choices: [], error: cause.message });
      });
    return () => ctrl.abort();
  }, [channelEndpoint, fixture, open, serverKnown, loaded, channelRetry]);

  function selectKind(value: string) {
    if (!isNetworkLogKind(value)) return;
    setKind(value);
    const row = settings?.find(entry => entry.kind === value);
    setServer(row?.targetGuildId ?? guildId);
    setChannel(row?.channelId ?? '');
  }

  async function save(disable: boolean) {
    if (fixture || saving || !csrfToken || (!disable && !choices.some(choice => choice.id === channel))) return;
    setSaving(true);
    setError('');
    try {
      const result = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify({ kind, destination: disable ? null : { guildId: server, channelId: channel } }),
      }).then(readResult);
      setSettings(result.settings);
      if (disable) { setServer(guildId); setChannel(''); }
      toast.success(disable ? 'Logging turned off' : 'Log destination saved');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not save logging.';
      setError(message);
      toast.error(message);
    } finally { setSaving(false); }
  }

  return <details className="rounded-xl border p-4 sm:p-5" onToggle={e => { if (!e.currentTarget.open) setChannelResult(null); setOpen(e.currentTarget.open); }}>
    <summary className="cursor-pointer font-semibold">Event logging</summary>
    <div className="mt-3 space-y-4">
      <p className="text-sm text-muted-foreground">Route member and ban events to private text channels. Logs show IDs and timestamps, never message content or mentions.</p>
      {fixture ? <p className="text-sm text-muted-foreground">Preview only. Connect a server to manage logging.</p>
        : !settings ? <>
          {error ? <div role="alert" className="space-y-2">
            <p className="text-sm text-destructive">{error}</p>
            <Button type="button" variant="outline" onClick={() => { setError(''); setRetry(retry + 1); }}>Retry</Button>
          </div> : <Skeleton className="h-20 w-full" />}
        </> : <>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="network-log-kind">Event type</Label>
              <Select value={kind} onValueChange={selectKind} disabled={saving}>
                <SelectTrigger id="network-log-kind" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {networkLogKinds.map(id => {
                    const row = settings.find(setting => setting.kind === id);
                    return <SelectItem key={id} value={id}>{networkLogLabels[id]} ({row ? row.active ? 'On' : 'Paused' : 'Off'})</SelectItem>;
                  })}
                </SelectContent>
              </Select>
            </div>
            <DiscordChannelPicker kind="server" label="Destination server" value={server}
              onChange={id => { setServer(id); setChannel(''); }} choices={servers} disabled={saving} unavailableLabel="Saved server (unavailable)" />
            <DiscordChannelPicker label="Private channel" value={channel}
              onChange={setChannel} choices={choices} disabled={saving || waitingChannels || !serverKnown}
              placeholder={waitingChannels ? 'Checking Discord…' : 'Choose a private channel'} unavailableLabel="Saved channel (unavailable)" />
          </div>
          {channelError && serverKnown && <div role="alert" className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-destructive">{channelError}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => { setChannelResult(null); setChannelRetry(channelRetry + 1); }}>Retry</Button>
          </div>}
          {!channelError && !waitingChannels && !choices.length && serverKnown && <p className="text-sm text-muted-foreground">No eligible text channels. Deny View Channel to @everyone and allow only staff roles.</p>}
          {!serverKnown && <p className="text-sm text-muted-foreground">The saved server is not currently available. Choose another destination or turn off this log.</p>}
          {current && !current.targetGuildId && <p className="text-sm text-muted-foreground">Destination details require Administrator in the receiving server.</p>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" disabled={!csrfToken || saving || waitingChannels || !serverKnown || !choices.some(choice => choice.id === channel) ||
              (current?.active === 1 && current.targetGuildId === server && current.channelId === channel)}
              onClick={() => void save(false)}>{current?.linkSuspended ? 'Verify and resume logging' : 'Save destination'}</Button>
            {current && <Button type="button" variant="outline" disabled={!csrfToken || saving} onClick={() => void save(true)}>Turn off</Button>}
            <span className="text-sm text-muted-foreground" role="status">
              {!current ? 'Off' : current.linkSuspended ? 'Paused until you verify and resume this route'
                : !current.active ? 'Paused: network link inactive' : current.lastOutcome ? outcomes[current.lastOutcome] : 'Waiting for an event'}
            </span>
            {current?.lastAttemptAt ? <time className="text-xs text-muted-foreground" dateTime={new Date(current.lastAttemptAt).toISOString()}>
              {new Date(current.lastAttemptAt).toLocaleString()}
            </time> : null}
          </div>
          {Boolean(current?.coalescedCount) && <p className="text-xs text-muted-foreground">
            Events skipped by the 15-second limit since saving: {current?.coalescedCount === 9999 ? '9,999+' : current?.coalescedCount.toLocaleString()}
          </p>}
          <p className="text-xs text-muted-foreground">The Gateway must be connected. During bursts, only one event of each type is posted every 15 seconds.</p>
        </>}
    </div>
  </details>;
}
