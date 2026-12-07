import { clearCreatorBundle, readCreatorBundle } from '@/lib/creator-bundle-handoff';
import { clearCampaignBundle, readCampaignBundle } from '@/lib/campaign-briefs';
import { readFixtureContentBundles, writeFixtureContentBundles } from '@/lib/content-bundles-fixture';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { useEffect, useState } from 'react';
import {
  buildContentBundleDraft, CONTENT_BUNDLE_PLATFORM_LABELS, parseContentBundleDraft,
  type ContentBundle, type ContentBundleDraft, type ContentBundlePlatform,
} from '../../shared/content-bundles';
import type { DestinationChannelOption, EmbedPublicationRecord } from '../../shared/types';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Textarea } from './ui/textarea';

type Props = { guildId: string; accountId?: string; csrfToken: string | null; isFixture: boolean };
type Edit = ContentBundleDraft & Partial<Pick<ContentBundle, 'id' | 'version'>>;
const blankLink = () => ({ id: crypto.randomUUID(), platform: 'youtube' as const, label: '', url: '' });
const blankBundle = (): Edit => {
  const links = [blankLink(), blankLink()];
  return { title: '', description: '', primaryId: links[0].id, links };
};
const fixtureChannelId = '100000000000000011';
const fixtureDestinations = [{ id: fixtureChannelId, name: 'creator-updates' }];
const hasPendingDelivery = (status: string | undefined) => status === 'pending' || status === 'ambiguous';
type Destination = Pick<DestinationChannelOption, 'id' | 'name'>;
type DeliveryResult = { ok?: boolean; error?: string; publication?: Pick<EmbedPublicationRecord, 'status' | 'discordMessageUrl'> };

export function ContentBundlesView(props: Props) {
  return <ContentBundlesWorkspace key={props.guildId + ':' + (props.accountId ?? '') + ':' + props.isFixture} {...props} />;
}

function ContentBundlesWorkspace({ guildId, accountId, csrfToken, isFixture }: Props) {
  const campaignScope = { guildId, accountId, isFixture };
  const [incomingCampaign, setIncomingCampaign] = useState(() => readCampaignBundle(campaignScope));
  const endpoint = '/api/guilds/' + encodeURIComponent(guildId) + '/content-bundles';
  const [bundles, setBundles] = useState<ContentBundle[]>(() => isFixture ? readFixtureContentBundles(guildId) : []);
  const [edit, setEdit] = useState<Edit>(blankBundle);
  const [incomingPost, setIncomingPost] = useState(() => readCreatorBundle(guildId, isFixture));
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [ready, setReady] = useState(isFixture);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState<ContentBundle | null>(null);
  const [remove, setRemove] = useState<ContentBundle | null>(null);
  const [destinations, setDestinations] = useState<Destination[] | null>(null);
  const [channelId, setChannelId] = useState('');
  const [delivery, setDelivery] = useState('');
  const [receipt, setReceipt] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<{ key: string; identity: string; uncertain: boolean } | null>(null);
  const [completedDelivery, setCompletedDelivery] = useState(false);
  const selected = bundles.find((bundle) => bundle.id === edit.id);
  const dirty = !selected || selected.version !== edit.version ||
    JSON.stringify(parseContentBundleDraft(edit)) !== JSON.stringify(parseContentBundleDraft(selected));

  useEffect(() => {
    if (isFixture) return;
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { bundles: ContentBundle[] };
      setBundles(data.bundles);
      setReady(true);
    }).catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [endpoint, isFixture, reload]);

  useEffect(() => {
    if (!review || isFixture) return;
    const controller = new AbortController();
    fetch(endpoint + '?destinations=1', { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { destinations: DestinationChannelOption[] };
      setDestinations(data.destinations);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setDelivery('Could not load Discord channels. Close and reopen to try again.');
        setDestinations([]);
      }
    });
    return () => controller.abort();
  }, [endpoint, isFixture, review]);

  function start(next: Edit) {
    setEdit(next);
    setError('');
    setStatus('');
  }

  const hasDraft = !!(edit.id || edit.title || edit.description || edit.links.some(link => link.url || link.label));
  function dismissCampaign() {
    clearCampaignBundle(campaignScope);
    setIncomingCampaign(null);
  }
  function acceptCampaign() {
    if (!incomingCampaign || hasDraft || busy || !ready || attempt?.uncertain) return;
    const pending = readCampaignBundle(campaignScope);
    if (!pending || JSON.stringify(pending) !== JSON.stringify(incomingCampaign)) {
      setIncomingCampaign(pending);
      setError('The pending campaign draft changed. Review it before using it.');
      return;
    }
    start(pending);
    dismissCampaign();
    setStatus('Campaign copied into a new bundle. Review and save it before sending.');
  }

  function acceptCreatorPost() {
    if (!incomingPost || edit.title || edit.description || edit.links.some(link => link.url || link.label)) return;
    const link = incomingPost.link;
    start({ title: incomingPost.title, description: '', primaryId: link.id, links: [link, blankLink()] });
    clearCreatorBundle(guildId, isFixture);
    setIncomingPost(null);
    setStatus('Post added as the primary link. Add another platform, then save.');
  }

  async function save() {
    if (busy || !ready) return;
    setError('');
    setStatus('');
    const draft = parseContentBundleDraft(edit);
    if (!draft) {
      setError('Add a title and two to six distinct HTTPS links that match their selected platforms.');
      return;
    }
    setBusy(true);
    try {
      let bundle: ContentBundle;
      if (isFixture) {
        bundle = { ...draft, id: edit.id ?? 'bundle_' + crypto.randomUUID(),
          version: (edit.version ?? 0) + 1, updatedAt: new Date().toISOString() };
      } else {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
          body: JSON.stringify({ ...draft, id: edit.id, version: edit.version }),
        });
        const data = await response.json() as { bundle?: ContentBundle; error?: string };
        if (!response.ok || !data.bundle) throw new Error(data.error ?? 'Could not save the bundle.');
        bundle = data.bundle;
      }
      const next = [bundle, ...bundles.filter(item => item.id !== bundle.id)];
      if (isFixture) writeFixtureContentBundles(guildId, next);
      setBundles(next);
      setEdit(bundle);
      setStatus('Bundle saved.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the bundle.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteBundle() {
    if (!remove || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!isFixture) {
        const response = await fetch(endpoint + '/' + encodeURIComponent(remove.id) + '?version=' + remove.version, {
          method: 'DELETE', headers: { 'X-CSRF-Token': csrfToken ?? '' },
        });
        if (!response.ok) {
          const data = await response.json() as { error?: string };
          throw new Error(data.error ?? 'Could not delete the bundle.');
        }
      }
      const next = bundles.filter(item => item.id !== remove.id);
      if (isFixture) writeFixtureContentBundles(guildId, next);
      setBundles(next);
      if (remove.id === edit.id) start(blankBundle());
      setRemove(null);
      setStatus('Bundle deleted.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not delete the bundle.');
      setRemove(null);
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!review || !channelId || !destinations?.some((channel) => channel.id === channelId) || busy || completedDelivery) return;
    const identity = [review.id, String(review.version), channelId].join(':');
    if (attempt?.uncertain && attempt.identity !== identity) return;
    const key = attempt?.identity === identity ? attempt.key : crypto.randomUUID();
    setBusy(true);
    setDelivery('');
    setReceipt(null);
    setAttempt({ identity, key, uncertain: true });
    try {
      if (isFixture) {
        setDelivery('Fixture message sent. No Discord message was posted.');
        setAttempt(null);
        setCompletedDelivery(true);
        return;
      }
      const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/embeds/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
        body: JSON.stringify({ ...buildContentBundleDraft(review), channelId, senderMode: 'bot', idempotencyKey: key }),
      });
      const data = await response.json() as DeliveryResult;
      if (!response.ok || !data.ok) {
        const uncertain = hasPendingDelivery(data.publication?.status) || (!data.publication && response.status >= 500);
        setAttempt(uncertain ? { identity, key, uncertain } : null);
        setDelivery(data.error ?? 'Could not confirm delivery.');
        return;
      }
      setReceipt(data.publication?.discordMessageUrl ?? null);
      setDelivery(data.publication?.discordMessageUrl ? 'Bundle sent.' : 'Delivery is recorded. No Discord message link is available.');
      setAttempt(null);
      setCompletedDelivery(true);
    } catch {
      setDelivery('Delivery is unknown. Check the channel before resuming this send.');
    } finally {
      setBusy(false);
    }
  }

  const openReview = (bundle: ContentBundle) => {
    if (!attempt?.uncertain) setChannelId('');
    setDestinations(isFixture ? fixtureDestinations : null);
    setCompletedDelivery(false);
    setDelivery('');
    setReceipt(null);
    setReview(bundle);
  };

  return <section className="space-y-5">
    {incomingCampaign && <aside className="space-y-2 rounded-lg border bg-card p-4" aria-label="Incoming campaign brief">
      <h2 className="font-semibold">Start a bundle from this campaign</h2>
      <p className="break-words text-sm">{incomingCampaign.title} · {incomingCampaign.links.length} links</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={acceptCampaign} disabled={hasDraft || busy || !ready || !!attempt?.uncertain}>Use campaign draft</Button>
        <Button variant="ghost" onClick={dismissCampaign}>Dismiss campaign</Button>
      </div>
      {hasDraft && <p className="text-xs text-muted-foreground">Start a blank bundle to use this campaign without replacing your current edits.</p>}
    </aside>}
    {incomingPost && <aside className="space-y-2 rounded-lg border bg-card p-4" aria-label="Incoming creator post">
      <h2 className="font-semibold">Start a bundle from this post</h2>
      <p className="text-sm">{incomingPost.title}</p>
      <div className="flex gap-2">
        <Button onClick={acceptCreatorPost} disabled={!!(edit.title || edit.description || edit.links.some(link => link.url || link.label))}>Use as primary link</Button>
        <Button variant="ghost" onClick={() => { clearCreatorBundle(guildId, isFixture); setIncomingPost(null); }}>Dismiss</Button>
      </div>
      {(edit.title || edit.description || edit.links.some(link => link.url || link.label)) && <p className="text-xs text-muted-foreground">Start a blank bundle to use this post without replacing your current edits.</p>}
    </aside>}
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold">Content bundles</h1>
      <Button variant="outline" disabled={busy || !ready || !!attempt?.uncertain} onClick={() => start(blankBundle())}>New bundle</Button>
    </header>
    {!ready && !loadError && <p role="status">Loading bundles…</p>}
    {loadError && <div className="flex items-center gap-3"><p role="alert">Could not load bundles.</p><Button variant="outline" onClick={() => { setLoadError(false); setReload(reload + 1); }}>Retry</Button></div>}
    {ready && <div className="grid gap-4 lg:grid-cols-[minmax(12rem,1fr)_minmax(24rem,2fr)]">
      <Card>
        <CardHeader><CardTitle>Saved bundles</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {bundles.length === 0 && <p className="text-sm text-muted-foreground">No saved bundles.</p>}
          {bundles.map((bundle) => <Button key={bundle.id} variant={bundle.id === edit.id ? 'secondary' : 'ghost'}
            aria-pressed={bundle.id === edit.id} className="w-full justify-start overflow-hidden" disabled={busy || !!attempt?.uncertain}
            onClick={() => start(bundle)}><span className="truncate">{bundle.title}</span></Button>)}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{selected ? 'Edit bundle' : 'New bundle'}</CardTitle></CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <fieldset disabled={busy || !!attempt?.uncertain} className="space-y-4">
              <div className="space-y-1.5"><Label htmlFor="content-bundle-title">Title</Label>
                <Input id="content-bundle-title" value={edit.title} maxLength={100}
                  onChange={(event) => setEdit({ ...edit, title: event.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="content-bundle-description">Description</Label>
                <Textarea id="content-bundle-description" value={edit.description} maxLength={700}
                  onChange={(event) => setEdit({ ...edit, description: event.target.value })} /></div>
              {edit.links.map((link, index) => {
                const update = (patch: Partial<typeof link>) =>
                  setEdit({ ...edit, links: edit.links.map((other) => other.id === link.id ? { ...other, ...patch } : other) });
                const prefix = 'bundle-link-' + index;
                return <fieldset key={link.id} className="space-y-2 rounded-md border p-3">
                  <legend className="px-1 text-sm font-medium">Link {index + 1}</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1.5"><Label htmlFor={prefix + '-platform'}>Platform</Label>
                      <Select value={link.platform} disabled={busy || !!attempt?.uncertain} onValueChange={(platform) => update({ platform: platform as ContentBundlePlatform })}>
                        <SelectTrigger id={prefix + '-platform'} className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>{Object.entries(CONTENT_BUNDLE_PLATFORM_LABELS).map(([value, label]) =>
                          <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                      </Select></div>
                    <div className="space-y-1.5"><Label htmlFor={prefix + '-label'}>Link label</Label>
                      <Input id={prefix + '-label'} value={link.label} maxLength={42} onChange={(event) => update({ label: event.target.value })} /></div>
                  </div>
                  <div className="space-y-1.5"><Label htmlFor={prefix + '-url'}>Content URL</Label>
                    <Input id={prefix + '-url'} type="url" value={link.url} maxLength={500} onChange={(event) => update({ url: event.target.value })} /></div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant={edit.primaryId === link.id ? 'secondary' : 'outline'} size="sm"
                      aria-pressed={edit.primaryId === link.id} onClick={() => setEdit({ ...edit, primaryId: link.id })}>
                      {edit.primaryId === link.id ? 'Primary link' : 'Make primary'}</Button>
                    {edit.links.length > 2 && <Button type="button" variant="ghost" size="sm" onClick={() => {
                      const links = edit.links.filter((other) => other.id !== link.id);
                      setEdit({ ...edit, links, primaryId: edit.primaryId === link.id ? links[0].id : edit.primaryId });
                    }}>Remove link</Button>}
                  </div>
                </fieldset>;
              })}
              <Button type="button" variant="outline" disabled={edit.links.length === 6}
                onClick={() => setEdit({ ...edit, links: [...edit.links, blankLink()] })}>Add alternate</Button>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy || !dirty || !!attempt?.uncertain}>Save bundle</Button>
              {selected && <Button type="button" variant="outline" disabled={busy || dirty}
                onClick={() => openReview(selected)}>{attempt?.uncertain ? 'Resume send' : 'Review send'}</Button>}
              {selected && <Button type="button" variant="ghost" disabled={busy || !!attempt?.uncertain} onClick={() => setRemove(selected)}>Delete bundle</Button>}
            </div>
            {status && <p role="status" className="text-sm">{status}</p>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </form>
        </CardContent>
      </Card>
    </div>}
    <Dialog open={!!review} onOpenChange={(open) => { if (!open && !busy) setReview(null); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Send content bundle</DialogTitle><DialogDescription>One message, sent as Intendant.</DialogDescription></DialogHeader>
        {review && <>
          <div className="space-y-2">
            <strong>{review.title}</strong>
            {review.description && <p className="text-sm text-muted-foreground">{review.description}</p>}
            <ul className="space-y-1 text-sm">{[...review.links].sort((a, b) => Number(b.id === review.primaryId) - Number(a.id === review.primaryId))
              .map((link) => <li key={link.id}><a href={link.url} target="_blank" rel="noreferrer" className="underline">
                {CONTENT_BUNDLE_PLATFORM_LABELS[link.platform]} · {link.label}</a>{link.id === review.primaryId ? ' (primary)' : ''}</li>)}</ul>
          </div>
          <DiscordChannelPicker id="bundle-channel" label="Discord channel" value={channelId} choices={destinations ?? []}
            disabled={busy || !!attempt?.uncertain || completedDelivery} onChange={setChannelId}
            placeholder={destinations ? destinations.length ? 'Choose a channel' : 'No writable channels' : 'Loading channels'} />
          {attempt?.uncertain && <p className="text-sm text-muted-foreground">Check the channel first. Resuming never repeats a recorded send, but can post if the original never reached Intendant.</p>}
          {delivery && <p role="status" className="text-sm">{delivery}</p>}
          {receipt && <a href={receipt} target="_blank" rel="noreferrer" className="text-sm underline">Open Discord message</a>}
          <DialogFooter>{attempt?.uncertain && <Button variant="ghost" disabled={busy} onClick={() => { setAttempt(null); setReview(null); }}>Stop trying</Button>}<Button variant="outline" disabled={busy} onClick={() => setReview(null)}>{completedDelivery ? 'Done' : 'Close'}</Button>
            {!completedDelivery && <Button disabled={busy || !destinations?.some((channel) => channel.id === channelId)}
              onClick={() => { void publish(); }}>{attempt?.uncertain ? 'Resume same send' : 'Send to Discord'}</Button>}</DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
    <Dialog open={!!remove} onOpenChange={(open) => { if (!open && !busy) setRemove(null); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Delete {remove?.title}?</DialogTitle><DialogDescription>Previously sent messages stay in Discord.</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setRemove(null)}>Cancel</Button>
          <Button variant="destructive" disabled={busy} onClick={() => { void deleteBundle(); }}>Delete saved bundle</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </section>;
}
