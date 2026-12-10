import { DiscordChannelPicker } from './DiscordChannelPicker';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { EmbedMessageDraft, EmbedPublicationRecord, EmbedsWorkspaceResponse } from '../../shared/types';
import { DISCORD_LIMITS } from '../../shared/embed-validation';
import { buildDashboardPath } from '@/lib/routing';
import { MAX_ROLLOUT_PLAN_NAME, MAX_ROLLOUT_PLANS, MAX_ROLLOUT_TARGETS as MAX_TARGETS, parseRolloutPlans, type RolloutPlan } from '@/lib/rollout-plans';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

type GuildChoice = { id: string; name: string };
type ChannelChoice = { id: string; name: string; categoryName?: string | null };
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
  planScope?: string;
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

export function MultiServerPublishView(props: Props) {
  const storageKey = props.planScope ? 'intendant:rollout:' + (props.isFixture ? 'fixture:' : 'live:') + props.planScope : null;
  return <MultiServerPublishWorkspace key={storageKey ?? 'no-storage'} {...props} storageKey={storageKey} />;
}

function MultiServerPublishWorkspace({ guilds, isFixture, onLoadDestinations, onPublish, storageKey }: Props & { storageKey: string | null }) {
  const [plans, setPlans] = useState<RolloutPlan[]>(() => {
    try { return storageKey ? parseRolloutPlans(localStorage.getItem(storageKey), DISCORD_LIMITS.CONTENT_MAX) : []; }
    catch { return []; }
  });
  const [planName, setPlanName] = useState('');
  const [planNotice, setPlanNotice] = useState('');
  const [restoring, setRestoring] = useState(false);
  const restoringRef = useRef(false);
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
  const canReview = !running && !restoring && count > 1 && count <= MAX_TARGETS && selection.length === count && Boolean(message.trim()) &&
    message.length <= DISCORD_LIMITS.CONTENT_MAX && !/\{\{\s*[a-zA-Z0-9_.]+\s*\}\}/.test(message);

  async function verifiedChannels(id: string) {
    const workspace = await onLoadDestinations(id);
    return workspace.guild.id === id && workspace.channelsStatus === 'available'
      ? workspace.availableChannels.filter(channel => !channel.isThread && channel.botCanSend).map(({ id, name, categoryName }) => ({ id, name, categoryName })) : [];
  }

  function writePlans(next: RolloutPlan[], notice: string) {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setPlans(next);
      setPlanNotice(notice);
      toast.success(notice);
    } catch {
      setPlanNotice('This browser could not update saved plans.');
      toast.error('This browser could not update saved plans.');
    }
  }

  function savePlan() {
    const label = planName.trim();
    if (!canReview || !label || plans.length >= MAX_ROLLOUT_PLANS) return;
    writePlans([...plans, { version: 1, id: crypto.randomUUID(), label, message,
      targets: selection.map(item => ({ guildId: item.guildId, channelId: item.channel.id })) }], 'Draft plan saved. Nothing was sent.');
    setPlanName('');
  }

  async function restorePlan(plan: RolloutPlan) {
    if (runningRef.current || restoringRef.current || loadingRef.current.size || review) return;
    const available = plan.targets.filter(target => guilds.some(guild => guild.id === target.guildId));
    restoringRef.current = true;
    setRestoring(true);
    setPlanNotice('Rechecking saved destinations.');
    setGuildId('');
    try {
      const restored = await Promise.all(available.map(async (target): Promise<Target> => {
        const channels = await verifiedChannels(target.guildId).catch(() => []);
        return { ...target, channels, channelId: channels.some(channel => channel.id === target.channelId) ? target.channelId : '',
          state: channels.length ? 'ready' : 'unavailable' };
      }));
      if (!active.current) return;
      setMessage(plan.message);
      setTargets(restored);
      const missing = plan.targets.length - restored.filter(target => target.channelId).length;
      const msg = missing ? 'Draft restored. Some destinations are no longer available. Choose replacements before reviewing.' : 'Draft restored and destinations checked. Review before publishing.';
      setPlanNotice(msg);
      toast.info(msg);
    } finally {
      restoringRef.current = false;
      if (active.current) setRestoring(false);
    }
  }

  async function addTarget() {
    if (runningRef.current || restoringRef.current || count >= MAX_TARGETS || !offered.some(guild => guild.id === guildId) ||
      loadingRef.current.has(guildId)) return;
    const id = guildId;
    loadingRef.current.add(id);
    setTargets(previous => [...previous, { guildId: id, channels: [], channelId: '', state: 'loading' }]);
    setGuildId('');
    try {
      const channels = await verifiedChannels(id);
      if (!active.current) return;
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
    if (!canReview || restoringRef.current) return;
    setReview({
      message,
      results: selection.map(destination => ({ destination, key: crypto.randomUUID(), status: 'waiting' })),
    });
  }

  async function confirm() {
    if (runningRef.current || restoringRef.current || !review || !canReview || review.message !== message || review.results.length !== selection.length ||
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
        const sentCount = results.filter(r => r.status === 'sent').length;
        toast.info(`Publishing complete: ${sentCount}/${results.length} confirmed sent.`);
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
      {storageKey && <Card>
        <CardHeader><CardTitle>Saved draft plans</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">Saved in this browser. Restoring a plan replaces the current draft and checks channels; it never sends.</p>
          {plans.length > 0 && <ul className="space-y-1" aria-label="Saved plans">{plans.map(plan => <li key={plan.id} className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 grow break-words text-sm font-medium">{plan.label} ({plan.targets.length} servers)</span>
            <Button type="button" variant="outline" size="sm" aria-label={'Restore ' + plan.label} disabled={running || restoring || targets.some(item => item.state === 'loading')}
              onClick={() => void restorePlan(plan)}>Restore</Button>
            <Button type="button" variant="ghost" size="sm" aria-label={'Delete ' + plan.label} disabled={running || restoring}
              onClick={() => writePlans(plans.filter(item => item.id !== plan.id), 'Plan deleted.')}>Delete</Button>
          </li>)}</ul>}
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); savePlan(); }}>
            <div className="min-w-0 grow space-y-1"><Label htmlFor="rollout-plan-name">Plan name</Label>
              <Input id="rollout-plan-name" maxLength={MAX_ROLLOUT_PLAN_NAME} value={planName} onChange={event => setPlanName(event.target.value)} disabled={running || restoring} /></div>
            <Button type="submit" variant="outline" disabled={!canReview || !planName.trim() || plans.length >= MAX_ROLLOUT_PLANS}>Save draft plan</Button>
          </form>
          {plans.length >= MAX_ROLLOUT_PLANS && <p className="text-xs text-muted-foreground">Delete a plan to save another.</p>}
          {planNotice && <p role="status" className="text-sm text-muted-foreground">{planNotice}</p>}
        </CardContent>
      </Card>}
      <Card>
        <CardHeader><CardTitle>Message</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <Label htmlFor="multi-server-message">Discord message</Label>
          <Textarea ref={messageField} id="multi-server-message" rows={5} value={message} maxLength={DISCORD_LIMITS.CONTENT_MAX}
            disabled={running || restoring} onChange={event => setMessage(event.target.value)} />
          <p className="text-xs text-muted-foreground">{/\{\{\s*[a-zA-Z0-9_.]+\s*\}\}/.test(message)
            ? 'Remove template variables before publishing to multiple servers.' : 'Mentions won’t send notifications.'}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Destinations ({count}/{MAX_TARGETS})</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <DiscordChannelPicker
              kind="server"
              id="multi-server-guild"
              label="Server"
              className="min-w-52 flex-1 sm:max-w-sm"
              value={guildId}
              choices={offered}
              disabled={running || restoring || count >= MAX_TARGETS || !offered.length}
              placeholder="Choose a server"
              onChange={setGuildId}
            />
            <Button type="button" variant="outline" disabled={running || restoring || !guildId || count >= MAX_TARGETS} onClick={() => void addTarget()}>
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
                  {guild && target.state === 'ready' ? <DiscordChannelPicker hideLabel label={'Channel for ' + guild.name} value={target.channelId} choices={target.channels} disabled={running || restoring}
                    onChange={channelId => setTargets(previous => previous.map(item => item.guildId === target.guildId ? { ...item, channelId } : item))} /> : guild && target.state === 'loading' ? <p role="status" className="text-xs text-muted-foreground">Checking channels…</p> :
                    <p className="text-xs text-muted-foreground">No verified channel available. Check access in Setup or remove this server.</p>}
                </div>
                <Button type="button" variant="ghost" size="sm" disabled={running || restoring || target.state === 'loading'}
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
            <AlertDialogCancel disabled={running || restoring}>Cancel</AlertDialogCancel>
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
        {!isFixture && (result.status === 'unknown' || result.status === 'not-sent') &&
          <a className="text-xs underline underline-offset-4" href={buildDashboardPath({ guildId: result.destination.guildId, tab: 'embeds', query: { studio: 'sent' } })}>Check Studio receipts</a>}
      </li>;
    })}
  </ul>;
}
