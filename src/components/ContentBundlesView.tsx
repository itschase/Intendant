import { DiscordPayloadPreview } from '@/components/DiscordPayloadPreview';
import { clearCreatorBundle, readCreatorBundle } from '@/lib/creator-bundle-handoff';
import { clearCreatorSelection, readCreatorSelection } from '@/lib/creator-selection-handoff';
import { clearCampaignBundle, readCampaignBundle } from '@/lib/campaign-briefs';
import { getBundlePreflight, moveBundleAlternate, type BundleField } from '@/lib/content-bundle-preflight';
import { readFixtureContentBundles, writeFixtureContentBundles } from '@/lib/content-bundles-fixture';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { useEffect, useState } from 'react';
import { EmbedPreview } from '@/components/EmbedPreview';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import {
  buildContentBundleDraft, CONTENT_BUNDLE_PLATFORM_LABELS, parseContentBundleDraft,
  type ContentBundle, type ContentBundleDraft, type ContentBundlePlatform,
} from '../../shared/content-bundles';
import type { DestinationChannelOption, EmbedPublicationRecord } from '../../shared/types';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from './ui/alert-dialog';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Textarea } from './ui/textarea';

type Props = { guildId: string; accountId?: string; csrfToken: string | null; isFixture: boolean; onOpenInStudio?: (draft: ContentBundleDraft) => void };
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

function ContentBundlesWorkspace({ guildId, accountId, csrfToken, isFixture, onOpenInStudio }: Props) {
  const campaignScope = { guildId, accountId, isFixture };
  const [incomingCampaign, setIncomingCampaign] = useState(() => readCampaignBundle(campaignScope));
  const [incomingSelection, setIncomingSelection] = useState(() => readCreatorSelection(campaignScope));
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
  const [showChecks, setShowChecks] = useState(false);
  const [pendingBundle, setPendingBundle] = useState<Edit | null>(null);
  const [draftPreview, setDraftPreview] = useState<ContentBundleDraft | null>(null);
  const [review, setReview] = useState<ContentBundle | null>(null);
  const [remove, setRemove] = useState<ContentBundle | null>(null);
  const [destinations, setDestinations] = useState<Destination[] | null>(null);
  const [channelId, setChannelId] = useState('');
  const [delivery, setDelivery] = useState('');
  const [receipt, setReceipt] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<{ key: string; identity: string; uncertain: boolean } | null>(null);
  const [completedDelivery, setCompletedDelivery] = useState(false);
  const selected = bundles.find((bundle) => bundle.id === edit.id);
  const { draft, blockers } = getBundlePreflight(edit);
  const alternates = edit.links.filter(link => link.id !== edit.primaryId);
  const dirty = !selected || selected.version !== edit.version ||
    JSON.stringify(draft) !== JSON.stringify(parseContentBundleDraft(selected));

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
    setShowChecks(false);
    setError('');
    setStatus('');
  }

  const hasDraft = !!(edit.id || edit.title || edit.description || edit.links.some(link => link.url || link.label));
  function requestBundle(next: Edit) {
    if (next.id && next.id === edit.id) return;
    if (hasDraft && dirty) setPendingBundle(next);
    else start(next);
  }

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

  function handleCreatorSelection(dismiss: boolean) {
    if (!incomingSelection || (!dismiss && (hasDraft || busy || !ready || attempt?.uncertain))) return;
    const latest = readCreatorSelection(campaignScope);
    if (!latest || JSON.stringify(latest) !== JSON.stringify(incomingSelection)) {
      setIncomingSelection(latest);
      setError(latest ? 'The Hub selection changed. Review the new list.' : 'This Hub selection expired. Pick the posts again in Creator Hub.');
      return;
    }
    if (!clearCreatorSelection(campaignScope, latest.id)) {
      setError('Could not clear the queued selection. Try again.');
      return;
    }
    if (!dismiss) {
      const links = latest.draft.links.length === 1 ? [...latest.draft.links, blankLink()] : latest.draft.links;
      start({ ...latest.draft, description: '', links });
      setStatus('Hub posts copied into a new bundle.');
    }
    setIncomingSelection(null);
  }

  function visibleBlocker(field: BundleField, linkId?: string) {
    return showChecks ? blockers.find(blocker => blocker.field === field && blocker.linkId === linkId)?.message : undefined;
  }

  function validateForReview() {
    if (draft) return draft;
    setShowChecks(true);
    const first = blockers[0];
    if (first) {
      const focusId = first.linkId ? 'bundle-link-' + edit.links.findIndex(link => link.id === first.linkId) + '-' + first.field
        : first.field === 'links' ? 'content-bundle-add-link' : 'content-bundle-' + first.field;
      document.getElementById(focusId)?.focus();
    }
    return null;
  }

  async function save() {
    if (busy || !ready || attempt?.uncertain) return;
    setError('');
    setStatus('');
    const draft = validateForReview();
    if (!draft) return;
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
      setShowChecks(false);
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
    {incomingSelection && <aside className="space-y-2 rounded-lg border bg-card p-4" aria-label="Posts from Creator Hub">
      <h2 className="font-semibold">Posts from Creator Hub</h2>
      <p className="text-sm font-medium">{incomingSelection.draft.title}</p>
      <ol className="space-y-1 text-sm">
        {[...incomingSelection.draft.links.filter(link => link.id === incomingSelection.draft.primaryId),
          ...incomingSelection.draft.links.filter(link => link.id !== incomingSelection.draft.primaryId)].map(link =>
          <li key={link.id} className="min-w-0 break-words">
            <a className="underline underline-offset-4" href={link.url} target="_blank" rel="noreferrer">{link.label}</a>
            {' · '}{CONTENT_BUNDLE_PLATFORM_LABELS[link.platform]}{link.id === incomingSelection.draft.primaryId ? ' · Primary' : ''}
          </li>)}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => handleCreatorSelection(false)} disabled={hasDraft || busy || !ready || !!attempt?.uncertain}>Create bundle draft</Button>
        <Button variant="ghost" onClick={() => handleCreatorSelection(true)}>Dismiss Hub selection</Button>
      </div>
      {hasDraft && <p className="text-xs text-muted-foreground">Start a blank bundle to use these posts without replacing your edits.</p>}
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
      <Button variant="outline" disabled={busy || !ready || !!attempt?.uncertain} onClick={() => requestBundle(blankBundle())}>New bundle</Button>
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
            onClick={() => requestBundle(bundle)}><span className="truncate">{bundle.title}</span></Button>)}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{selected ? 'Edit bundle' : 'New bundle'}</CardTitle></CardHeader>
        <CardContent>
          <form noValidate className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <fieldset disabled={busy || !!attempt?.uncertain} className="space-y-4">
              <div className="space-y-1.5"><Label htmlFor="content-bundle-title">Title</Label>
                <Input id="content-bundle-title" value={edit.title} maxLength={100} {...bundleFieldA11y('content-bundle-title', visibleBlocker('title'))}
                  onChange={(event) => setEdit({ ...edit, title: event.target.value })} />
                <BundleFieldError id="content-bundle-title" message={visibleBlocker('title')} /></div>
              <div className="space-y-1.5"><Label htmlFor="content-bundle-description">Description</Label>
                <Textarea id="content-bundle-description" value={edit.description} maxLength={700}
                  {...bundleFieldA11y('content-bundle-description', visibleBlocker('description'))}
                  onChange={(event) => setEdit({ ...edit, description: event.target.value })} />
                <BundleFieldError id="content-bundle-description" message={visibleBlocker('description')} /></div>
              {edit.links.map((link, index) => {
                const update = (patch: Partial<typeof link>) =>
                  setEdit({ ...edit, links: edit.links.map((other) => other.id === link.id ? { ...other, ...patch } : other) });
                const prefix = 'bundle-link-' + index;
                const alternateIndex = alternates.findIndex(alternate => alternate.id === link.id);
                const labelError = visibleBlocker('label', link.id);
                const urlError = visibleBlocker('url', link.id);
                const move = (direction: -1 | 1) => setEdit({
                  ...edit, links: moveBundleAlternate(edit.links, edit.primaryId, link.id, direction),
                });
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
                      <Input id={prefix + '-label'} value={link.label} maxLength={42} {...bundleFieldA11y(prefix + '-label', labelError)}
                        onChange={(event) => update({ label: event.target.value })} />
                      <BundleFieldError id={prefix + '-label'} message={labelError} /></div>
                  </div>
                  <div className="space-y-1.5"><Label htmlFor={prefix + '-url'}>Content URL</Label>
                    <Input id={prefix + '-url'} type="url" value={link.url} maxLength={500} {...bundleFieldA11y(prefix + '-url', urlError)}
                      onChange={(event) => update({ url: event.target.value })} />
                    <BundleFieldError id={prefix + '-url'} message={urlError} /></div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant={edit.primaryId === link.id ? 'secondary' : 'outline'} size="sm"
                      aria-pressed={edit.primaryId === link.id} onClick={() => setEdit({ ...edit, primaryId: link.id })}>
                      {edit.primaryId === link.id ? 'Primary link' : 'Make primary'}</Button>
                    {alternateIndex >= 0 && alternates.length > 1 && <>
                      <Button type="button" variant="ghost" size="sm" disabled={alternateIndex === 0}
                        aria-label={'Move Link ' + (index + 1) + ' earlier'} onClick={() => move(-1)}>Move earlier</Button>
                      <Button type="button" variant="ghost" size="sm" disabled={alternateIndex === alternates.length - 1}
                        aria-label={'Move Link ' + (index + 1) + ' later'} onClick={() => move(1)}>Move later</Button>
                    </>}
                    {edit.links.length > 2 && <Button type="button" variant="ghost" size="sm" onClick={() => {
                      const links = edit.links.filter((other) => other.id !== link.id);
                      setEdit({ ...edit, links, primaryId: edit.primaryId === link.id ? links[0].id : edit.primaryId });
                    }}>Remove link</Button>}
                  </div>
                </fieldset>;
              })}
              <BundleFieldError id="content-bundle-add-link" message={visibleBlocker('links')} />
              <Button id="content-bundle-add-link" type="button" variant="outline" disabled={edit.links.length === 6}
                onClick={() => setEdit({ ...edit, links: [...edit.links, blankLink()] })}>Add alternate</Button>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy || !dirty || !!attempt?.uncertain}>Save bundle</Button>
              <Button type="button" variant="outline" disabled={busy || !!attempt?.uncertain}
                onClick={() => { const draft = validateForReview(); if (draft) setDraftPreview(draft); }}>Preview draft</Button>
              {selected && onOpenInStudio && <Button type="button" variant="outline" disabled={busy || dirty || !!attempt?.uncertain}
                onClick={() => { const draft = validateForReview(); if (draft) onOpenInStudio(draft); }}>Customize in Studio</Button>}
              {selected && <Button type="button" variant="outline" disabled={busy || dirty}
                onClick={() => openReview(selected)}>{attempt?.uncertain ? 'Resume send' : 'Review send'}</Button>}
              {selected && <Button type="button" variant="ghost" disabled={busy || !!attempt?.uncertain} onClick={() => setRemove(selected)}>Delete bundle</Button>}
            </div>
            {showChecks && blockers.length > 0 && <p role="alert" className="text-sm text-destructive">Check the highlighted fields before continuing.</p>}
            {status && <p role="status" className="text-sm">{status}</p>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </form>
        </CardContent>
      </Card>
    </div>}
    <AlertDialog open={!!pendingBundle} onOpenChange={open => { if (!open) setPendingBundle(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Discard unsaved bundle changes?</AlertDialogTitle>
          <AlertDialogDescription>The current edits will not carry over to the next bundle.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep editing</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (pendingBundle) start(pendingBundle); }}>Discard changes</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <Dialog open={!!draftPreview} onOpenChange={open => { if (!open) setDraftPreview(null); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Content bundle preview</DialogTitle><DialogDescription>Draft only. No channel selected.</DialogDescription></DialogHeader>
        {draftPreview && <><BundleDiscordPreview bundle={draftPreview} inspectPayload /><BundleSendContents bundle={draftPreview} showUrls /></>}
        <DialogFooter><Button type="button" variant="outline" onClick={() => setDraftPreview(null)}>Back to editing</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={!!review} onOpenChange={(open) => { if (!open && !busy) setReview(null); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Send content bundle</DialogTitle><DialogDescription>One message, sent as Intendant.</DialogDescription></DialogHeader>
        {review && <>
          <BundleDiscordPreview bundle={review} />
          <BundleSendContents bundle={review} />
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

function bundleFieldA11y(id: string, message: string | undefined) {
  return message ? { 'aria-invalid': true as const, 'aria-describedby': id + '-error' } : {};
}

function BundleFieldError({ id, message }: { id: string; message?: string }) {
  return message ? <p id={id + '-error'} className="text-sm text-destructive">{message}</p> : null;
}

function BundleDiscordPreview({ bundle, inspectPayload }: { bundle: ContentBundleDraft; inspectPayload?: boolean }) {
  const [width, setWidth] = useState<'desktop' | 'mobile'>('mobile');
  const draft = buildContentBundleDraft(bundle);
  const validation = validateAndRenderEmbedDraft({ ...draft, variables: {}, senderMode: 'bot' });
  return <><EmbedPreview messageMode={draft.messageMode} validation={validation} senderName="Intendant"
    previewWidth={width} onPreviewWidthChange={setWidth} />
    {inspectPayload && <DiscordPayloadPreview validation={validation} />}</>;
}

function BundleSendContents({ bundle, showUrls }: { bundle: ContentBundleDraft; showUrls?: boolean }) {
  const links = [...bundle.links].sort((a, b) => Number(b.id === bundle.primaryId) - Number(a.id === bundle.primaryId));
  return <div className="min-w-0 space-y-2">
    <p className="break-words font-semibold">{bundle.title}</p>
    {bundle.description && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{bundle.description}</p>}
    <ol aria-label="Bundle link order" className="space-y-2 text-sm">{links.map(link => <li key={link.id} className="break-words">
      <a href={link.url} target="_blank" rel="noreferrer" className="underline">
        {CONTENT_BUNDLE_PLATFORM_LABELS[link.platform]} · {link.label}</a>{link.id === bundle.primaryId ? ' (primary)' : ''}
      {showUrls && <p className="break-all text-xs text-muted-foreground">{link.url}</p>}
    </li>)}</ol>
  </div>;
}
