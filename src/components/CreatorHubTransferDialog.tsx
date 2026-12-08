import type { EmbedMessageDraft } from '../../shared/types';
import { useId, useRef, useState } from 'react';
import { createCreatorHubDraft, emptyCreatorHub, validateCreatorHub, type CreatorHub, type CreatorHubResponse } from '../../shared/creator-hub';
import { BLUEPRINT_LIMIT, makeCreatorBlueprint, prepareBlueprintHub } from '../../shared/portable-blueprints';
import { fixtureHubs } from '@/lib/creator-hub-fixture';
import { parseError } from '@/lib/guild-read-retry';
import { buildDashboardPath } from '@/lib/routing';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

export type CreatorHubTransferDestination = { id: string; name: string };

type Props = {
  hub: CreatorHub;
  guildId: string;
  csrfToken: string | null;
  destinations: ReadonlyArray<CreatorHubTransferDestination>;
  dirty?: boolean;
  isFixture?: boolean;
  onOpenDestination?: (guildId: string) => void;
  onOpenStudio?: (guildId: string, seed: { title: string; draft: EmbedMessageDraft }) => void;
};

const hubPath = (guildId: string) => '/api/guilds/' + encodeURIComponent(guildId) + '/creator-hub';
const errorMessage = (reason: unknown) => reason instanceof Error ? reason.message : 'Could not check the destination.';
const occupied = () => new Error('That server already has a saved Creator Hub. Nothing was replaced.');
const uncertain = () => new Error('The copy could not be confirmed. Check the destination before trying again.');

function destinationIsEmpty(response: CreatorHubResponse) {
  const hub = validateCreatorHub(response.hub);
  return response.version === 0 && !response.refresh && !hub.sections.length && !hub.profileLinks?.length &&
    !hub.coverUrl && !hub.creatorName && !hub.introduction && hub.title === emptyCreatorHub.title;
}

export function CreatorHubTransferDialog(props: Props) {
  const [open, setOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  if (!props.hub.sections.length && !props.hub.profileLinks?.length) return null;
  return <Dialog open={open} onOpenChange={next => { if (!copying) setOpen(next); }}>
    <DialogTrigger asChild><Button type="button" variant="outline" disabled={props.dirty}>Copy to another server</Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto" showCloseButton={!copying}>
      <DialogHeader>
        <DialogTitle>Copy Creator Hub</DialogTitle>
        <DialogDescription>Copy the design and current posts to an empty Hub. Channels, refresh settings, and sent messages stay behind.</DialogDescription>
      </DialogHeader>
      {open && <TransferForm {...props} onCopyingChange={setCopying} />}
    </DialogContent>
  </Dialog>;
}

function TransferForm({ hub, guildId, csrfToken, destinations, isFixture, dirty, onOpenDestination, onOpenStudio, onCopyingChange }: Props & {
  onCopyingChange: (pending: boolean) => void;
}) {
  const id = useId();
  const active = useRef(false);
  const [selectedId, setSelectedId] = useState('');
  const [checked, setChecked] = useState<{ id: string; snapshot: string }>();
  const [saved, setSaved] = useState<CreatorHubTransferDestination>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const choices = destinations.filter(destination => destination.id !== guildId && /^\d{17,20}$/.test(destination.id));
  const destination = choices.find(choice => choice.id === selectedId);

  // Keep source scene settings, but use the same public-link filtering and
  // immutable, visible feed snapshot as a portable Creator Hub import.
  function buildSnapshot() {
    return validateCreatorHub(prepareBlueprintHub(makeCreatorBlueprint(hub).data));
  }

  async function check() {
    if (!destination || busy || active.current || dirty || (!isFixture && !csrfToken)) return;
    setChecked(undefined);
    setError('');
    active.current = true;
    setBusy(true);
    try {
      const snapshot = JSON.stringify(buildSnapshot());
      let result: CreatorHubResponse;
      if (isFixture) result = fixtureHubs.get(destination.id) ?? { hub: emptyCreatorHub, version: 0 };
      else {
        const response = await fetch(hubPath(destination.id), { cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw await parseError(response);
        result = await response.json() as CreatorHubResponse;
      }
      if (!destinationIsEmpty(result)) throw occupied();
      setChecked({ id: destination.id, snapshot });
    } catch (reason) { setError(errorMessage(reason)); }
    finally { active.current = false; setBusy(false); }
  }

  async function copy() {
    if (!destination || checked?.id !== destination.id || busy || active.current || dirty || (!isFixture && !csrfToken)) return;
    active.current = true;
    setBusy(true);
    onCopyingChange(true);
    setError('');
    setChecked(undefined);
    try {
      const snapshot = buildSnapshot();
      if (JSON.stringify(snapshot) !== checked.snapshot) throw new Error('The source Hub changed. Check the destination again.');
      if (isFixture) {
        const current = fixtureHubs.get(destination.id) ?? { hub: emptyCreatorHub, version: 0 };
        if (!destinationIsEmpty(current)) throw occupied();
        fixtureHubs.set(destination.id, { hub: snapshot, version: 1 });
      } else {
        let response: Response;
        try {
          response = await fetch(hubPath(destination.id), {
            method: 'PUT', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
            body: JSON.stringify({ hub: snapshot, version: 0 }),
          });
        } catch { throw uncertain(); }
        if (response.status === 409) throw occupied();
        if (response.status >= 500) throw uncertain();
        if (!response.ok) throw await parseError(response);
        const confirmation = await response.json().catch(() => null) as CreatorHubResponse | null;
        if (confirmation?.version !== 1) throw uncertain();
      }
      setSaved(destination);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { active.current = false; setBusy(false); onCopyingChange(false); }
  }

  function download() {
    setError('');
    try {
      const blueprint = makeCreatorBlueprint(buildSnapshot());
      const data = JSON.stringify(blueprint, null, 2);
      if (new TextEncoder().encode(data).length > BLUEPRINT_LIMIT) throw new Error('This blueprint is larger than 24 KB. Copy it directly to another server instead.');
      const href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.download = 'creator-hub.blueprint.json';
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 0);
    } catch (reason) { setError(errorMessage(reason)); }
  }

  if (saved) return <>
    <p role="status">Copied to {saved.name}. Nothing was posted.</p>
    <DialogFooter><Button asChild><a href={buildDashboardPath({ guildId: saved.id, tab: 'creator-hub' })} onClick={event => {
      if (onOpenDestination && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        onOpenDestination(saved.id);
      }
    }}>Open Creator Hub</a></Button></DialogFooter>
  </>;

  return <>
    <div className="space-y-2">
      <Label htmlFor={id}>Destination server</Label>
      <Select value={selectedId} disabled={busy || !choices.length} onValueChange={value => {
        setSelectedId(value); setChecked(undefined); setError('');
      }}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={choices.length ? 'Choose a server' : 'No other eligible servers'} />
        </SelectTrigger>
        <SelectContent>{choices.map(choice => <SelectItem key={choice.id} value={choice.id}>{choice.name}</SelectItem>)}</SelectContent>
      </Select>
      {checked && <p role="status">{destination?.name} has an empty Creator Hub.</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
    <DialogFooter className="flex-wrap">
      <Button type="button" variant="ghost" disabled={busy || dirty} onClick={download}>Download blueprint</Button>
      {onOpenStudio && destination && <Button type="button" variant="outline" disabled={busy || dirty} onClick={() => {
        try {
          const snapshot = buildSnapshot();
          onOpenStudio(destination.id, { title: snapshot.title, draft: createCreatorHubDraft(snapshot) });
        } catch (reason) { setError(errorMessage(reason)); }
      }}>Open in Embed Studio</Button>}
      {checked && checked.id === destination?.id
        ? <Button type="button" disabled={busy || dirty} onClick={() => void copy()}>Copy Hub</Button>
        : <Button type="button" disabled={!destination || busy || dirty || (!isFixture && !csrfToken)} onClick={() => void check()}>
          {busy ? 'Checking…' : 'Check destination'}
        </Button>}
    </DialogFooter>
  </>;
}
