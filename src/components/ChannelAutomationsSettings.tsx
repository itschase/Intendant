import { useId, useState } from 'react';
import { toast } from 'sonner';
import {
  defaultChannelCooldownSeconds, minimumReactionSetCooldownSeconds, parseChannelReactions,
  type ChannelAutomationOutcome, type ChannelAutomationSetting, type ChannelAutomationWorkspace,
} from '../../shared/channel-automation-settings';
import type { PermissionReviewChannel } from '../../shared/types';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Switch } from './ui/switch';

const outcomeLabels: Record<ChannelAutomationOutcome, string> = {
  pending: 'Processing', applied: 'Applied', already_exists: 'Thread already exists',
  blocked: 'Blocked by permissions', failed: 'Discord rejected the action',
  rate_limited: 'Discord rate limit', unconfirmed: 'Unconfirmed', changed: 'Settings changed before delivery',
  emoji_unavailable: 'Reaction emoji unavailable', message_missing: 'Original message unavailable',
};
const blank = (channelId: string): ChannelAutomationSetting => ({
  channelId, reaction: '', threadName: '', enabled: false, revision: 0, cooldownSeconds: defaultChannelCooldownSeconds,
});

export function ChannelAutomationsSettings({ guildId, csrfToken, channels }: {
  guildId: string; csrfToken: string; channels: PermissionReviewChannel[];
}) {
  const id = useId();
  const [workspace, setWorkspace] = useState<ChannelAutomationWorkspace | null>(null);
  const [draft, setDraft] = useState<ChannelAutomationSetting>(blank(''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endpoint = '/api/guilds/' + encodeURIComponent(guildId) + '/channel-automations';
  const saved = workspace?.settings.find(item => item.channelId === draft.channelId);
  const scoped = workspace?.scopedChannelIds.includes(draft.channelId);
  const choices = channels.filter(channel => workspace?.scopedChannelIds.includes(channel.id) ||
    workspace?.settings.some(setting => setting.channelId === channel.id));
  const selectable = [...choices, ...(workspace?.settings ?? []).filter(setting => !choices.some(c => c.id === setting.channelId))
    .map(setting => ({ id: setting.channelId, name: 'Saved channel (' + setting.channelId + ')' }))];
  const changed = draft.reaction !== (saved?.reaction ?? '') || draft.threadName !== (saved?.threadName ?? '') ||
    draft.enabled !== (saved?.enabled ?? false) || (draft.cooldownSeconds ?? defaultChannelCooldownSeconds) !==
    (saved?.cooldownSeconds ?? defaultChannelCooldownSeconds);
  const reactions = parseChannelReactions(draft.reaction);
  const minCooldown = (reactions?.length ?? 0) > 1 ? minimumReactionSetCooldownSeconds : defaultChannelCooldownSeconds;
  const cooldown = draft.cooldownSeconds ?? defaultChannelCooldownSeconds;
  const valid = Boolean(reactions && (reactions.length || draft.threadName.trim())) &&
    Number.isInteger(cooldown) && cooldown >= minCooldown && cooldown <= 3600;

  async function request(method: 'GET' | 'POST', body?: object, success?: string) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method, ...(body && { body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken } }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) throw new Error(data?.error || 'Could not load channel automations.');
      const next = data as ChannelAutomationWorkspace;
      setWorkspace(next);
      setDraft(next.settings.find(item => item.channelId === draft.channelId) ?? blank(draft.channelId));
      if (success) toast.success(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update channel automations.');
    } finally {
      setBusy(false);
    }
  }

  return <details className="rounded-lg border p-3 sm:p-4" onToggle={event => {
    if (event.currentTarget.open && !workspace && !busy && !error) void request('GET');
  }}>
    <summary className="cursor-pointer font-semibold">Channel automations</summary>
    <div className="mt-3 space-y-4">
      <p className="text-sm text-muted-foreground">React to new member posts or start a thread in an opted-in channel. Intendant processes at most one post per channel during its cooldown.</p>
      {busy && !workspace && <p role="status" className="text-sm text-muted-foreground">Loading settings.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {(!workspace && error) && <Button type="button" variant="outline" disabled={busy} onClick={() => void request('GET')}>Retry</Button>}
      {workspace && <>
        {workspace.scopedChannelIds.length === 0 &&
          <p className="text-sm text-muted-foreground">No channels are configured for the Node Gateway pilot in this server.</p>}
        {selectable.length > 0 && <DiscordChannelPicker label="Automation channel" value={draft.channelId}
          choices={selectable} disabled={busy} onChange={channelId => {
            setError('');
            setDraft(workspace.settings.find(item => item.channelId === channelId) ?? blank(channelId));
          }} />}
        {draft.channelId && <>
          {!scoped && <p className="text-sm text-muted-foreground">This channel is outside the configured Gateway scope.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={id + '-reaction'}>Reaction emojis</Label>
              <Input id={id + '-reaction'} aria-describedby={id + '-reaction-help'} placeholder="Optional" maxLength={484}
                value={draft.reaction} disabled={busy} onChange={event => {
                  const reaction = event.target.value;
                  const multiple = (parseChannelReactions(reaction)?.length ?? 0) > 1;
                  setDraft({ ...draft, reaction, cooldownSeconds: multiple ? Math.max(cooldown, minimumReactionSetCooldownSeconds) : cooldown });
                }} />
              <p id={id + '-reaction-help'} className="text-xs text-muted-foreground">Separate up to five emojis with spaces. Use Unicode or unrestricted emojis from this server.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={id + '-thread'}>Thread name</Label>
              <Input id={id + '-thread'} placeholder="Optional" maxLength={100} value={draft.threadName} disabled={busy}
                onChange={event => setDraft({ ...draft, threadName: event.target.value })} />
            </div>
          </div>
          <div className="max-w-xs space-y-1.5">
            <Label htmlFor={id + '-cooldown'}>Cooldown in seconds</Label>
            <Input id={id + '-cooldown'} type="number" min={minCooldown} max={3600} value={draft.cooldownSeconds ?? defaultChannelCooldownSeconds}
              aria-describedby={id + '-cooldown-help'} disabled={busy}
              onChange={event => setDraft({ ...draft, cooldownSeconds: Number(event.target.value) })} />
            <p id={id + '-cooldown-help'} className="text-xs text-muted-foreground">{minCooldown}–3,600 seconds. Reaction sets require five minutes or longer.</p>
          </div>
          <div className="flex items-center gap-2">
            <Switch id={id + '-enable'} checked={draft.enabled && Boolean(scoped)} disabled={busy || !scoped}
              onCheckedChange={enabled => setDraft({ ...draft, enabled })} />
            <Label htmlFor={id + '-enable'}>Enable automation</Label>
          </div>
          {saved?.enabled && scoped && <p className="text-xs text-muted-foreground">
            Enabled in settings. Delivery requires the Node Gateway to forward new posts from this channel.
          </p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy || !changed || !valid ||
              (!scoped && (draft.enabled || !saved))} onClick={() => void request('POST', draft, 'Channel automation saved')}>Save</Button>
            {changed && <Button type="button" variant="ghost" disabled={busy}
              onClick={() => setDraft(saved ?? blank(draft.channelId))}>Reset</Button>}
            {saved?.enabled && <Button type="button" variant="outline" disabled={busy}
              onClick={() => void request('POST', { action: 'pause', channelId: saved.channelId, revision: saved.revision },
                'Channel automation paused')}>Pause</Button>}
            {saved && !saved.enabled && <Button type="button" variant="outline" disabled={busy}
              onClick={() => void request('POST', { ...saved, action: 'remove' }, 'Channel automation removed')}>Remove paused automation</Button>}
          </div>
        </>}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">Recent actions</p>
            <Button type="button" variant="outline" size="sm" disabled={busy || changed}
              onClick={() => void request('GET')}>Refresh settings and actions</Button>
          </div>
          {!workspace.recent.length ? <p className="text-sm text-muted-foreground">No action receipts in the last hour.</p>
            : <ul className="divide-y rounded-md border">
              {workspace.recent.map(receipt => <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-2 text-sm"
                key={receipt.channelId + ':' + receipt.messageId + ':' + receipt.action + ':' + (receipt.emoji ?? '')}>
                <span className="font-medium">{receipt.action === 'reaction' ? 'Reaction' + (receipt.emoji ? ' ' + receipt.emoji : '') : 'Thread'}</span>
                <span>{outcomeLabels[receipt.status]}</span>
                <time className="text-xs text-muted-foreground" dateTime={new Date(receipt.attemptedAt).toISOString()}>
                  {new Date(receipt.attemptedAt).toLocaleTimeString()}
                </time>
                <a className="break-all text-xs underline" target="_blank" rel="noreferrer"
                  href={'https://discord.com/channels/' + guildId + '/' + receipt.channelId + '/' + receipt.messageId}>
                  {receipt.messageId}<span className="sr-only"> (opens message in Discord)</span>
                </a>
              </li>)}
            </ul>}
        </div>
      </>}
    </div>
  </details>;
}
