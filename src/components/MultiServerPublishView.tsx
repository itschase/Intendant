import { useEffect, useRef, useState } from 'react';
import type { EmbedMessageDraft, EmbedPublicationRecord, EmbedsWorkspaceResponse } from '../../shared/types';
import { DISCORD_LIMITS } from '../../shared/embed-validation';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

const MAX_TARGETS = 5;
type GuildChoice = { id: string; name: string };
type ChannelChoice = { id: string; name: string };
type Destination = {
  guildId: string;
  guildName: string;
  channel: ChannelChoice;
};
type Target = {
  guildId: string;
  channels: ChannelChoice[];
  channelId: string;
  state: 'loading' | 'ready' | 'unavailable';
};
export type MultiServerDirectPublishInput = {
  draft: EmbedMessageDraft;
  messageMode: 'classic';
  channelId: string;
  senderMode: 'bot';
  allowedRoleIds: [];
  isTest: false;
  idempotencyKey: string;
};
type PublishResult = { ok: boolean; error?: string; code?: string; publication?: EmbedPublicationRecord | null };
type TargetResult = {
  destination: Destination;
  key: string;
  status: 'waiting' | 'sending' | 'sent' | 'not-sent' | 'unknown';
  note?: string;
  receipt?: { id: string; messageId: string | null };
};
type Batch = { message: string; results: TargetResult[] };
type Props = {
  guilds: readonly GuildChoice[];
  isFixture: boolean;
  onLoadDestinations: (guildId: string) => Promise<EmbedsWorkspaceResponse>;
  onPublish: (guildId: string, input: MultiServerDirectPublishInput) => Promise<PublishResult>;
};

function describeResult(result: PublishResult, destination: Destination): Pick<TargetResult, 'status' | 'note' | 'receipt'> {
  const record = result.publication;
  const safeRecord = record && record.guildId === destination.guildId && record.channelId === destination.channel.id &&
    record.senderMode === 'bot' && record.threadId === null && !record.isTest ? record : null;
  const receipt = safeRecord ? { id: safeRecord.id, messageId: safeRecord.discordMessageId } : undefined;
  if (result.ok && safeRecord?.status === 'sent' && receipt?.messageId) return { status: 'sent', receipt };
  if (safeRecord?.status === 'failed' || safeRecord?.status === 'blocked_permissions' || safeRecord?.status === 'rate_limited') {
    return { status: 'not-sent', note: result.error ?? safeRecord.errorMessage ?? 'Discord did not accept this message.', receipt };
  }
  return { status: 'unknown', note: result.error ?? 'Check this channel or the server’s Studio before sending again.', receipt };
}

function discordMessageLink(destination: Destination, messageId: string | null | undefined) {
  const ids = [destination.guildId, destination.channel.id, messageId];
  if (ids.some(id => typeof id !== 'string' || !/^\d{17,20}$/.test(id))) return undefined;
  return 'https://discord.com/channels/' + ids.join('/');
}

export function MultiServerPublishView({ guilds, isFixture, onLoadDestinations, onPublish }: Props) {
  const [message, setMessage] = useState('');
  const [guildId, setGuildId] = useState('');
  const [targets, setTargets] = useState<Target[]>([]);
  const [review, setReview] = useState<Batch | null>(null);
  const [completed, setCompleted] = useState<TargetResult[][]>([]);
  const [running, setRunning] = useState(false);
  const reviewTrigger = useRef<HTMLButtonElement>(null);
  const messageField = useRef<HTMLTextAreaElement>(null);
  const active = useRef(true);
  const runningRef = useRef(false);
  const loadingRef = useRef(new Set<string>());
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const offered = guilds.filter(guild => !targets.some(target => target.guildId === guild.id));
  const count = targets.length;
  const selection = targets.flatMap<Destination>(target => {
    const guild = guilds.find(item => item.id === target.guildId);
    const channel = target.channels.find(item => item.id === target.channelId);
    return guild && channel && target.state === 'ready' ? [{ guildId: guild.id, guildName: guild.name, channel }] : [];
  });
  const canReview = !running && count > 1 && count <= MAX_TARGETS && selection.length === count && Boolean(message.trim()) &&
    message.length <= DISCORD_LIMITS.CONTENT_MAX && !/\{\{\s*[a-zA-Z0-9_.]+\s*\}\}/.test(message);

  async function addTarget() {
    if (runningRef.current || count >= MAX_TARGETS || !offered.some(guild => guild.id === guildId) ||
      loadingRef.current.has(guildId)) return;
    const id = guildId;
    loadingRef.current.add(id);
    setTargets(previous => [...previous, { guildId: id, channels: [], channelId: '', state: 'loading' }]);
    setGuildId('');
    try {
      const workspace = await onLoadDestinations(id);
      if (!active.current) return;
      const channels = workspace.guild.id === id && workspace.channelsStatus === 'available'
        ? workspace.availableChannels.filter(channel => !channel.isThread && channel.botCanSend).map(({ id, name }) => ({ id, name }))
        : [];
      setTargets(previous => previous.map(target => target.guildId === id ?
        { ...target, channels, state: channels.length ? 'ready' : 'unavailable' } : target));
    } catch {
      if (active.current) setTargets(previous => previous.map(target => target.guildId === id ?
        { ...target, channels: [], state: 'unavailable' } : target));
    } finally {
      loadingRef.current.delete(id);
    }
  }

  function openReview() {
    if (!canReview) return;
    setReview({
      message,
      results: selection.map(destination => ({ destination, key: crypto.randomUUID(), status: 'waiting' })),
    });
  }

  async function confirm() {
    if (runningRef.current || !review || !canReview || review.message !== message || review.results.length !== selection.length ||
      review.results.some(({ destination }) => !selection.some(item =>
        item.guildId === destination.guildId && item.channel.id === destination.channel.id))) return;
    const batch = review;
    runningRef.current = true;
    setRunning(true);
    const results = [...batch.results];
    function update(index: number, patch: Partial<TargetResult>) {
      results[index] = { ...results[index], ...patch };
      if (active.current) setReview({ ...batch, results: [...results] });
    }
    try {
      for (const [index, item] of results.entries()) {
        if (!active.current) break;
        if (item.status !== 'waiting') continue;
        update(index, { status: 'sending' });
        try {
          const result = await onPublish(item.destination.guildId, {
            draft: { content: batch.message, embeds: [], attachments: [], linkButtons: [], componentsV2: [] },
            messageMode: 'classic', channelId: item.destination.channel.id, senderMode: 'bot',
            allowedRoleIds: [], isTest: false, idempotencyKey: item.key,
          });
          update(index, describeResult(result, item.destination));
        } catch {
          update(index, { status: 'unknown', note: 'Response lost. Check this channel or the server’s Studio before sending again.' });
        }
      }
      if (active.current) {
        setCompleted(previous => [results, ...previous].slice(0, 5));
        setReview(null);
        // A future send must be newly composed and reviewed, never a batch replay.
        setMessage('');
      }
    } finally {
      runningRef.current = false;
      if (active.current) setRunning(false);
    }
  }

  return (
    <section className="max-w-4xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-[28px] font-semibold sm:text-[32px]">Multi-server publishing</h1>
        <p className="text-sm text-muted-foreground">Send one message as Intendant to selected channels. Access is checked separately on every server. Receipts are saved in each server’s Studio.</p>
        {isFixture && <p className="text-sm text-muted-foreground">Fixture mode. No Discord messages are sent.</p>}
      </div>
      <Card>
        <CardHeader><CardTitle>Message</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <Label htmlFor="multi-server-message">Discord message</Label>
          <Textarea ref={messageField} id="multi-server-message" rows={5} value={message} maxLength={DISCORD_LIMITS.CONTENT_MAX}
            disabled={running} onChange={event => setMessage(event.target.value)} />
          <p className="text-xs text-muted-foreground">{/\{\{\s*[a-zA-Z0-9_.]+\s*\}\}/.test(message)
            ? 'Remove template variables before publishing to multiple servers.' : 'Mentions won’t send notifications.'}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Destinations ({count}/{MAX_TARGETS})</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="multi-server-guild">Server</Label>
              <Select value={guildId} onValueChange={setGuildId} disabled={running || count >= MAX_TARGETS || !offered.length}>
                <SelectTrigger id="multi-server-guild" className="max-w-full"><SelectValue placeholder="Choose a server" /></SelectTrigger>
                <SelectContent>{offered.map(guild => <SelectItem key={guild.id} value={guild.id}>{guild.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Button type="button" variant="outline" disabled={running || !guildId || count >= MAX_TARGETS} onClick={() => void addTarget()}>
              Add server
            </Button>
          </div>
          {guilds.length < 2 && <p className="text-sm text-muted-foreground">At least two accessible servers are required.</p>}
          <ul className="space-y-2">
            {targets.map(target => {
              const guild = guilds.find(item => item.id === target.guildId);
              return <li key={target.guildId} className="flex flex-wrap items-end justify-between gap-2 rounded-md border border-border p-3">
                <div className="min-w-0 space-y-1">
                  <p className="break-words text-sm font-medium">{guild?.name ?? 'Server no longer available'}</p>
                  {guild && target.state === 'ready' ? <Select value={target.channelId} disabled={running}
                    onValueChange={channelId => setTargets(previous => previous.map(item => item.guildId === target.guildId ? { ...item, channelId } : item))}>
                    <SelectTrigger aria-label={'Channel for ' + guild.name} className="max-w-full"><SelectValue placeholder="Choose a channel" /></SelectTrigger>
                    <SelectContent>{target.channels.map(channel => <SelectItem key={channel.id} value={channel.id}>#{channel.name}</SelectItem>)}</SelectContent>
                  </Select> : guild && target.state === 'loading' ? <p role="status" className="text-xs text-muted-foreground">Checking channels…</p> :
                    <p className="text-xs text-muted-foreground">No verified channel available. Check access in Setup or remove this server.</p>}
                </div>
                <Button type="button" variant="ghost" size="sm" disabled={running || target.state === 'loading'}
                  aria-label={'Remove ' + (guild?.name ?? 'server')} onClick={() => setTargets(previous => previous.filter(item => item.guildId !== target.guildId))}>
                  Remove
                </Button>
              </li>;
            })}
          </ul>
          <Button type="button" ref={reviewTrigger} disabled={!canReview} onClick={openReview}>Review destinations</Button>
        </CardContent>
      </Card>
      {completed.length > 0 && <Card role="region" aria-label="Publishing results">
        <CardHeader><CardTitle>Publishing results</CardTitle></CardHeader>
        <CardContent className="space-y-3">{completed.map(results =>
          <div key={results[0].key} className="rounded-md border border-border p-3"><ResultList results={results} isFixture={isFixture} /></div>
        )}</CardContent>
      </Card>}
      <AlertDialog open={review !== null} onOpenChange={open => { if (!open && !runningRef.current) setReview(null); }}>
        <AlertDialogContent className="max-h-[90dvh] overflow-y-auto" onEscapeKeyDown={event => { if (runningRef.current) event.preventDefault(); }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (reviewTrigger.current && !reviewTrigger.current.disabled) reviewTrigger.current.focus();
            else messageField.current?.focus();
          }}>
          <AlertDialogHeader>
            <AlertDialogTitle>Publish to {review?.results.length ?? 0} servers?</AlertDialogTitle>
            <AlertDialogDescription>{isFixture ? 'No live Discord sends.' : 'Keep this page open until results appear. Intendant attempts each destination once and does not retry failed or uncertain sends.'}</AlertDialogDescription>
          </AlertDialogHeader>
          {review && <>
            <div className="max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-sm">{review.message}</div>
            <ResultList results={review.results} isFixture={isFixture} />
          </>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={running}>Cancel</AlertDialogCancel>
            <Button type="button" disabled={running || !canReview} onClick={() => void confirm()}>{running ? 'Publishing…' : 'Publish messages'}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function ResultList({ results, isFixture }: { results: TargetResult[]; isFixture: boolean }) {
  const labels = { waiting: 'Ready', sending: 'Sending…', sent: isFixture ? 'Simulated sent' : 'Sent', 'not-sent': 'Not sent', unknown: 'Not confirmed' };
  return <ul aria-live="polite" className="space-y-2">
    {results.map(result => {
      const link = !isFixture && result.status === 'sent' ? discordMessageLink(result.destination, result.receipt?.messageId) : undefined;
      return <li key={result.key} className="break-words text-sm">
        <p><span className="font-medium">{result.destination.guildName} / #{result.destination.channel.name}</span> · {labels[result.status]}</p>
        {result.note && <p className="text-xs text-muted-foreground">{result.note}</p>}
        {result.receipt && <p className="text-xs text-muted-foreground">Receipt: {result.receipt.id}</p>}
        {link && <a className="text-xs underline underline-offset-4" href={link} target="_blank" rel="noreferrer">View message</a>}
      </li>;
    })}
  </ul>;
}
