import { useId, useState } from 'react';
import { toast } from 'sonner';
import type { PermissionReviewChannel } from '../../shared/types';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Switch } from './ui/switch';
import { Textarea } from './ui/textarea';

type Setting = { channelId: string; content: string; intervalSeconds: number; enabled: boolean;
  state: 'idle' | 'posting' | 'cleanup' | 'uncertain'; lastMessageId: string | null; previousMessageId: string | null };
type Settings = { available: boolean; settings: Setting[] };

export function StickyMessagesSettings({ guildId, csrfToken, channels }: {
  guildId: string; csrfToken: string; channels: PermissionReviewChannel[];
}) {
  const id = useId();
  const [list, setList] = useState<Settings | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [channel, setChannel] = useState('');
  const [content, setContent] = useState('');
  const [interval, setIntervalSeconds] = useState(120);
  const [enabled, setEnabled] = useState(false);
  const [candidateId, setCandidateId] = useState('');
  const base = '/api/guilds/' + encodeURIComponent(guildId) + '/sticky-messages';
  const selected = list?.settings.find(setting => setting.channelId === channel);
  const options = channels.filter(item => item.canSend).map(item => ({ id: item.id, name: item.name }));
  for (const saved of list?.settings ?? []) {
    if (!options.some(item => item.id === saved.channelId)) options.push({ id: saved.channelId, name: 'Unavailable channel ' + saved.channelId });
  }

  async function request(mode: 'load' | 'save' | 'reconcile') {
    if (working) return;
    setWorking(true);
    setError('');
    try {
      const response = await fetch(base, mode !== 'load' ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify(mode === 'reconcile' ? { action: 'reconcile', channelId: channel, candidateId: candidateId.trim() || null }
          : { channelId: channel, content, intervalSeconds: interval, enabled }) } : undefined);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not manage sticky messages.');
      setList(result);
      if (mode === 'save' && result.available) toast.success(enabled ? 'Sticky message saved.' : 'Sticky message paused.');
      if (mode === 'reconcile') { setCandidateId(''); toast.success('Discord receipt verified.'); }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not manage sticky messages.';
      setError(message);
      if (mode !== 'load') toast.error(message);
    } finally { setWorking(false); }
  }

  return <section className="space-y-3 rounded-lg border p-4" aria-labelledby={id + '-title'}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id={id + '-title'} className="font-semibold">Sticky messages</h2>
      <Button type="button" variant="outline" size="sm" disabled={working} onClick={() => void request('load')}>
        {list ? 'Refresh notices' : 'Manage notices'}
      </Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {list?.available === false && <p className="text-sm text-muted-foreground">Sticky messages are not enabled on this installation.</p>}
    {list?.available && <form className="space-y-3" onSubmit={event => { event.preventDefault(); void request('save'); }}>
      <p className="text-sm text-muted-foreground">The Gateway must be opted in to this channel. Saving does not send a message.</p>
      <DiscordChannelPicker kind="channel" id={id + '-channel'} label="Notice channel" value={channel}
        choices={options} disabled={working} onChange={value => {
          const current = list.settings.find(setting => setting.channelId === value);
          setChannel(value); setContent(current?.content ?? ''); setIntervalSeconds(current?.intervalSeconds ?? 120);
          setEnabled(current?.enabled ?? false); setCandidateId('');
        }} />
      {channel && <>
        <div className="space-y-1.5">
          <Label htmlFor={id + '-notice'}>Notice</Label>
          <Textarea id={id + '-notice'} rows={3} value={content} maxLength={1800} required onChange={event => setContent(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={id + '-interval'}>Minimum refresh interval (seconds)</Label>
          <Input id={id + '-interval'} className="max-w-28" type="number" min={60} max={3600} required
            value={Number.isNaN(interval) ? '' : interval} onChange={event => setIntervalSeconds(event.target.valueAsNumber)} />
        </div>
        <div className="flex items-center gap-2">
          <Switch id={id + '-enabled'} checked={enabled} onCheckedChange={setEnabled} />
          <Label htmlFor={id + '-enabled'}>Refresh after new messages</Label>
        </div>
        {selected?.state === 'uncertain' && <div className="space-y-2 rounded-md border p-3">
          <p role="status" className="text-sm text-muted-foreground">Discord did not confirm the last send. Replacements are paused. If you find the new notice in Discord, verify its message ID here.</p>
          <Label htmlFor={id + '-receipt'}>New notice message ID</Label>
          <Input id={id + '-receipt'} value={candidateId} maxLength={20} inputMode="numeric" className="max-w-xs" onChange={event => setCandidateId(event.target.value)} />
          <Button type="button" variant="outline" disabled={working || !/^\d{17,20}$/.test(candidateId.trim())}
            onClick={() => void request('reconcile')}>Verify notice</Button>
        </div>}
        {selected?.state === 'cleanup' && selected.previousMessageId && <div className="space-y-2 rounded-md border p-3">
          <p role="status" className="text-sm text-muted-foreground">Remove the previous notice in Discord if it is still there, then verify it is gone.</p>
          <a className="block text-sm underline" target="_blank" rel="noreferrer"
            href={'https://discord.com/channels/' + guildId + '/' + channel + '/' + selected.previousMessageId}>Open previous notice</a>
          <Button type="button" variant="outline" disabled={working} onClick={() => void request('reconcile')}>Verify removal</Button>
        </div>}
        {selected?.lastMessageId && <a className="block text-sm underline" target="_blank" rel="noreferrer"
          href={'https://discord.com/channels/' + guildId + '/' + channel + '/' + selected.lastMessageId}>Open last confirmed notice</a>}
        <Button type="submit" disabled={working || !content.trim() || (!selected && !enabled)}>Save notice</Button>
      </>}
    </form>}
  </section>;
}
