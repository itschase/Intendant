import type { ChannelCheck } from '@/lib/routing';
import { useMemo, useRef, useState } from 'react';
import { IconHash, IconSpeakerphone } from '@tabler/icons-react';
import type { GuildRolesResponse, PermissionReviewChannel } from '../../shared/types';
import type { IntendantAdapter } from '@/lib/data-adapter';
import { AdapterError } from '@/lib/data-adapter';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { StudioSelect } from './ui/studio-select';
import { StatusBadge } from './StatusBadge';
import { StickyMessagesSettings } from './StickyMessagesSettings';
import { ChannelAutomationsSettings } from './ChannelAutomationsSettings';
import { ChannelMirrorRehearsal } from './ChannelMirrorRehearsal';

const permissions = [
  ['canSend', 'Post messages'],
  ['canEmbed', 'Use embeds'],
  ['canAttach', 'Attach files'],
  ['canManageWebhooks', 'Manage webhooks'],
] as const;
type Permission = typeof permissions[number][0];
type Kind = PermissionReviewChannel['type'];
type Result = { state: 'idle' | 'loading' } | { state: 'ready'; channels: PermissionReviewChannel[]; checkedAt: string } | { state: 'unavailable'; message: string; retryAt?: number };
type Props = { guildId: string; guildName?: string; adapter: Pick<IntendantAdapter, 'getGuildRoles'>; initialPermission?: ChannelCheck; stickyCsrfToken?: string | null };
const types = { text: 'Text', announcement: 'Announcement' } as const;
const optionAll = { value: 'all', label: 'All types' };
const permissionOptions = [{ value: 'all', label: 'Any permission' }, ...permissions.map(([value, label]) => ({ value, label }))];

function searched(channel: PermissionReviewChannel, raw: string) {
  const query = raw.normalize('NFKC').trim().toLowerCase();
  const url = /^https:\/\/(?:canary\.|ptb\.)?discord\.com\/channels\/\d{17,20}\/(\d{17,20})(?:\/\d{17,20})?\/?$/.exec(query);
  const mention = /^<#(\d{17,20})>$/.exec(query);
  if (url || mention) return channel.id === (url ?? mention)?.[1];
  return channel.name.normalize('NFKC').toLowerCase().includes(query.replace(/^#/, '')) || channel.id.includes(query);
}

function readSnapshot(data: GuildRolesResponse, guildId: string): Result {
  if (data.guild.id !== guildId || !data.userAuthority.authorized) return { state: 'unavailable', message: 'Access to this server could not be confirmed.' };
  if (data.rateLimited) return { state: 'unavailable', message: 'Discord is limiting channel checks. Wait before rechecking.',
    retryAt: Number.isFinite(data.retryAfterSeconds) && data.retryAfterSeconds && data.retryAfterSeconds > 0
      ? Date.now() + data.retryAfterSeconds * 1000 : undefined };
  if (data.installationStatus === 'not_installed') return { state: 'unavailable', message: 'Install Intendant to check channel permissions.' };
  if (data.installationStatus !== 'installed' || data.channelCoverage.status !== 'partial_verified' || !Array.isArray(data.deliveryChannels)) {
    return { state: 'unavailable', message: 'Discord did not verify channel permissions. No previous results are shown.' };
  }
  return { state: 'ready', checkedAt: data.checkedAt, channels: [...data.deliveryChannels]
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)) };
}

export function ChannelDirectoryView(props: Props) {
  return <ChannelDirectory key={props.guildId} {...props} />;
}

function ChannelDirectory({ guildId, guildName, adapter, initialPermission, stickyCsrfToken }: Props) {
  const [result, setResult] = useState<Result>({ state: 'idle' });
  const busy = useRef(false);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [permission, setPermission] = useState<Permission | 'all'>(initialPermission ?? 'all');
  const [onlyBlocked, setOnlyBlocked] = useState(false);
  const [limit, setLimit] = useState(24);

  async function load() {
    if (busy.current) return;
    if (result.state === 'unavailable' && result.retryAt && Date.now() < result.retryAt) {
      setResult({ ...result, message: 'Wait ' + Math.ceil((result.retryAt - Date.now()) / 1000) + 's before rechecking.' });
      return;
    }
    busy.current = true;
    setResult({ state: 'loading' });
    try {
      setResult(readSnapshot(await adapter.getGuildRoles(guildId), guildId));
    } catch (error) {
      setResult({ state: 'unavailable', message: error instanceof AdapterError && [401, 403].includes(error.status)
        ? 'Access to this server could not be confirmed.' : 'Could not check channels. Try again.' });
    } finally { busy.current = false; }
  }

  const matched = useMemo(() => {
    if (result.state !== 'ready') return [];
    return result.channels.filter(channel => {
      if (kind !== 'all' && channel.type !== kind) return false;
      if (!searched(channel, query)) return false;
      if (permission !== 'all') return channel[permission] !== onlyBlocked;
      return !onlyBlocked || permissions.some(([key]) => !channel[key]);
    });
  }, [result, query, kind, permission, onlyBlocked]);
  const hasFilter = !!query || kind !== 'all' || permission !== 'all' || onlyBlocked;
  const clear = () => { setQuery(''); setKind('all'); setPermission('all'); setOnlyBlocked(false); setLimit(24); };
  const checkedAt = result.state === 'ready' ? new Date(result.checkedAt.replace(/ \(simulated\)$/, '')) : undefined;
  const loadLabel = result.state === 'idle' ? 'Check channels' : result.state === 'loading' ? 'Checking channels' : 'Recheck channels';

  return <section className="mx-auto min-w-0 max-w-5xl space-y-5" aria-labelledby="channel-directory-heading">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h1 id="channel-directory-heading" className="text-balance text-2xl font-semibold">Channel Directory</h1>
        <p className="break-words text-sm text-muted-foreground">{guildName ? 'Message channels in ' + guildName : 'Message channels for this server'}</p>
      </div>
      <Button type="button" onClick={() => void load()} disabled={result.state === 'loading'}>{loadLabel}</Button>
    </header>
    {result.state === 'idle' && <p className="text-sm text-muted-foreground">
      {initialPermission ? 'This view will show channels with “' + permissions.find(([key]) => key === initialPermission)?.[1] + '” allowed. You can switch to blocked channels after the check.'
        : 'Check the text and announcement channels you can see.'}
    </p>}
    {result.state === 'loading' && <p role="status" className="text-sm text-muted-foreground">Reading channel permissions from Discord.</p>}
    {result.state === 'unavailable' && <p role="alert" className="text-sm text-muted-foreground">{result.message}</p>}
    {result.state === 'ready' && <>
      <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3 sm:p-4">
        <div className="min-w-48 flex-1 space-y-1.5">
          <Label htmlFor="channel-directory-search">Find a channel</Label>
          <Input type="search" id="channel-directory-search" maxLength={180} value={query} placeholder="Name, channel link or ID"
            onChange={event => { setQuery(event.target.value); setLimit(24); }} />
        </div>
        <StudioSelect label="Channel type" value={kind} options={[optionAll, ...Object.entries(types).map(([value, label]) => ({ value, label }))]}
          onChange={value => { if (value === 'text' || value === 'announcement' || value === 'all') { setKind(value); setLimit(24); } }} />
        <StudioSelect label="Permission" value={permission} options={permissionOptions}
          onChange={value => { if (value === 'all' || permissions.some(([key]) => key === value)) { setPermission(value as Permission | 'all'); setLimit(24); } }} />
        <Button type="button" variant={onlyBlocked ? 'secondary' : 'outline'} aria-pressed={onlyBlocked} onClick={() => {
          setOnlyBlocked(!onlyBlocked); setLimit(24);
        }}>Show blocked</Button>
        {hasFilter && <Button type="button" variant="ghost" onClick={clear}>Clear filters</Button>}
      </div>
      <div className="flex flex-wrap justify-between gap-1 text-sm text-muted-foreground">
        <p className="tabular-nums" role="status">{matched.length} of {result.channels.length} checked channels</p>
        {checkedAt && Number.isFinite(checkedAt.valueOf()) && <p>Checked <time dateTime={checkedAt.toISOString()}>{checkedAt.toLocaleString()}</time>{result.checkedAt.endsWith(' (simulated)') && ' (sample)'}</p>}
      </div>
      {matched.length ? <ul className="divide-y overflow-hidden rounded-lg border" aria-label="Checked channels">
        {matched.slice(0, limit).map(channel => {
          const Icon = channel.type === 'text' ? IconHash : IconSpeakerphone;
          return <li key={channel.id} className="grid min-w-0 gap-2 p-3 lg:grid-cols-[minmax(12rem,1fr)_minmax(0,2fr)] lg:items-center">
            <div className="flex min-w-0 items-start gap-2">
              <Icon size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <a className="break-words text-sm font-semibold hover:underline" href={'https://discord.com/channels/' + encodeURIComponent(guildId) + '/' + encodeURIComponent(channel.id)}
                  target="_blank" rel="noreferrer">{channel.name}<span className="sr-only"> (opens Discord)</span></a>
                <p className="break-all text-xs text-muted-foreground">{types[channel.type]} · {channel.id}</p>
              </div>
            </div>
            <ul className="grid min-w-0 grid-cols-2 gap-1.5 sm:grid-cols-4" aria-label={'Bot permissions for ' + channel.name}>
              {permissions.map(([key, label]) => <li key={key} className="min-w-0 space-y-1">
                <p className="text-xs text-muted-foreground">{label}</p>
                <StatusBadge tone={channel[key] ? 'success' : 'warning'} label={channel[key] ? 'Allowed' : 'Blocked'} />
              </li>)}
            </ul>
          </li>;
        })}
      </ul> : <p className="text-sm text-muted-foreground">{result.channels.length ? 'No channels match these filters.' : 'No visible text or announcement channels were returned.'}</p>}
      {matched.length > limit && <Button type="button" variant="outline" onClick={() => setLimit(previous => previous + 24)}>Show more channels</Button>}
      <p className="text-xs text-muted-foreground">Bot permissions only. Threads, feature settings, and actual delivery aren’t checked here.</p>
      {stickyCsrfToken && <StickyMessagesSettings guildId={guildId} csrfToken={stickyCsrfToken} channels={result.channels} />}
      {stickyCsrfToken && <ChannelAutomationsSettings guildId={guildId} csrfToken={stickyCsrfToken} channels={result.channels} />}
      <ChannelMirrorRehearsal />
    </>}
  </section>;
}
