import { useEffect, useState } from 'react';
import { isNetworkLogKind, networkLogKinds, networkLogLabels, type NetworkLogKind, type NetworkLogSetting } from '../../shared/network-event-logging';
import { DiscordChannelPicker, type DiscordChannelChoice } from './DiscordChannelPicker';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';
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
  const [channelError, setChannelError] = useState('');
  const [retry, setRetry] = useState(0);
  const [kind, setKind] = useState<NetworkLogKind>('member_join');
  const [server, setServer] = useState(guildId);
  const [channel, setChannel] = useState('');
  const [choices, setChoices] = useState<DiscordChannelChoice[]>([]);
  const [waitingChannels, setWaitingChannels] = useState(false);
  const [saving, setSaving] = useState(false);
  const endpoint = '/api/guilds/' + encodeURIComponent(guildId) + '/network/logging';
  const current = settings?.find(row => row.kind === kind);
  const serverKnown = servers.some(option => option.id === server);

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
    if (!open || fixture || !settings || !serverKnown) return;
    const ctrl = new AbortController();
    setWaitingChannels(true);
    setChoices([]);
    setChannelError('');
    fetch(endpoint + '?destination=' + encodeURIComponent(server), { signal: ctrl.signal })
      .then(readResult).then(result => { if (!ctrl.signal.aborted) setChoices(result.channels); })
      .catch(cause => { if (!ctrl.signal.aborted) setChannelError(cause.message); })
      .finally(() => { if (!ctrl.signal.aborted) setWaitingChannels(false); });
    return () => ctrl.abort();
  }, [endpoint, fixture, open, server, serverKnown, settings]);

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

  return <details className="rounded-xl border p-4 sm:p-5" onToggle={e => setOpen(e.currentTarget.open)}>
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
            <DiscordChannelPicker kind="server" label="Event type" value={kind} onChange={selectKind}
              choices={networkLogKinds.map(id => ({ id, name: networkLogLabels[id], detail: settings.some(row => row.kind === id) ? 'Configured' : 'Off' }))}
              disabled={saving} />
            <DiscordChannelPicker kind="server" label="Destination server" value={server}
              onChange={id => { setServer(id); setChannel(''); }} choices={servers} disabled={saving} unavailableLabel="Saved server (unavailable)" />
            <DiscordChannelPicker label="Private channel" value={channel}
              onChange={setChannel} choices={choices} disabled={saving || waitingChannels || !serverKnown}
              placeholder={waitingChannels ? 'Checking Discord…' : 'Choose a private channel'} unavailableLabel="Saved channel (unavailable)" />
          </div>
          {channelError && serverKnown && <p role="alert" className="text-sm text-destructive">{channelError}</p>}
          {!channelError && !waitingChannels && !choices.length && serverKnown && <p className="text-sm text-muted-foreground">No eligible text channels. Deny View Channel to @everyone and allow only staff roles.</p>}
          {!serverKnown && <p className="text-sm text-muted-foreground">The saved server is not currently available. Choose another destination or turn off this log.</p>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" disabled={!csrfToken || saving || waitingChannels || !serverKnown || !choices.some(choice => choice.id === channel) ||
              (current?.targetGuildId === server && current.channelId === channel)} onClick={() => void save(false)}>Save destination</Button>
            {current && <Button type="button" variant="outline" disabled={!csrfToken || saving} onClick={() => void save(true)}>Turn off</Button>}
            <span className="text-sm text-muted-foreground" role="status">
              {!current ? 'Off' : !current.active ? 'Paused: network link inactive' : current.lastOutcome ? outcomes[current.lastOutcome] : 'Waiting for an event'}
            </span>
            {current?.lastAttemptAt ? <time className="text-xs text-muted-foreground" dateTime={new Date(current.lastAttemptAt).toISOString()}>
              {new Date(current.lastAttemptAt).toLocaleString()}
            </time> : null}
          </div>
          <p className="text-xs text-muted-foreground">The Gateway must be connected. During bursts, only one event of each type is posted every 15 seconds.</p>
        </>}
    </div>
  </details>;
}
