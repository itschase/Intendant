import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { memberPerkLimit, memberPerkPath, memberPerkStatus, memberPerksApiPath, parseMemberPerkSettings, type MemberPerk } from '../../shared/member-perks';
import { DiscordRolePicker } from '@/components/DiscordRolePicker';
import { MemberPerkCard } from '@/components/MemberPerkCard';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogCancel } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

type Data = { perks: MemberPerk[]; roles: { id: string; name: string }[] | null };
type ArchivePage = { perks: MemberPerk[]; nextCursor: string | null };
type Scope = 'active' | 'archived';
type Action = 'create' | 'close' | 'restore';
type Props = { guildId: string; csrfToken: string | null; fixture: boolean };
const blank = { title: '', description: '', requiredRoleId: 'none', rewardUrl: '', cap: '25' };
const blankArchive = { perks: [], nextCursor: null };

export function MemberPerksView(props: Props) {
  return <MemberPerksWorkspace key={props.guildId} {...props} />;
}

async function readPerks<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, credentials: 'same-origin' });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? 'Could not load member perks.');
  return result as T;
}

function MemberPerksWorkspace({ guildId, csrfToken, fixture }: Props) {
  const path = memberPerksApiPath(guildId);
  const [draft, setDraft] = useState(blank);
  const [data, setData] = useState<Data>();
  const [archive, setArchive] = useState<ArchivePage | undefined>(fixture ? blankArchive : undefined);
  const [scope, setScope] = useState<Scope>('active');
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [activeError, setActiveError] = useState('');
  const [archiveError, setArchiveError] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);
  const [activeRevision, setActiveRevision] = useState(0);
  const [archiveRevision, setArchiveRevision] = useState(0);
  const [preview, setPreview] = useState<MemberPerk | 'draft'>();
  const [confirmation, setConfirmation] = useState<{ action: 'close' | 'restore'; perk: MemberPerk }>();

  useEffect(() => {
    const controller = new AbortController();
    const load = fixture ? Promise.resolve({ perks: [], roles: [{ id: '100000000000000001', name: 'Member' }] })
      : readPerks<Data>(path + '?scope=active', controller.signal);
    void load.then(next => { if (!controller.signal.aborted) setData(next); }, failure => {
      if (!controller.signal.aborted) setActiveError(failure instanceof Error ? failure.message : 'Could not load member perks.');
    });
    return () => controller.abort();
  }, [fixture, path, activeRevision]);

  useEffect(() => {
    if (scope !== 'archived' || fixture) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ scope: 'archived' });
    if (cursor !== null) query.set('after', cursor);
    void readPerks<ArchivePage>(path + '?' + query, controller.signal)
      .then(next => { if (!controller.signal.aborted) setArchive(next); }, failure => {
        if (!controller.signal.aborted) setArchiveError(failure instanceof Error ? failure.message : 'Could not load the archive.');
      });
    return () => controller.abort();
  }, [archiveRevision, cursor, fixture, path, retry, scope]);

  const selectedRole = draft.requiredRoleId === 'none' ? null : draft.requiredRoleId;
  const settings = parseMemberPerkSettings({ ...draft, requiredRoleId: selectedRole, claimCap: Number(draft.cap) });
  const roleUnverified = Boolean(selectedRole && !data?.roles?.some(role => role.id === selectedRole));
  const editable = Boolean(csrfToken) || fixture;
  const previewPerk = preview === 'draft' ? {
    title: draft.title.trim(), description: draft.description.trim(), requiredRoleId: selectedRole,
    claimCap: Number(draft.cap), claimCount: 0, createdAt: 0, closedAt: null, id: '',
  } : preview;
  const previewRole = previewPerk?.requiredRoleId
    ? data?.roles?.find(role => role.id === previewPerk.requiredRoleId)?.name ?? 'Selected role (not verified)' : 'Any member';
  const loadError = scope === 'active' ? activeError : archiveError;
  const atLimit = (data?.perks.length ?? 0) >= memberPerkLimit;

  function changeScope(value: string) {
    if (value !== 'active' && value !== 'archived') return;
    if (value === 'archived' && !fixture) { setArchive(undefined); setCursor(null); setArchiveError(''); }
    setScope(value);
    setError('');
  }

  function refresh() {
    if (scope === 'active') { setActiveError(''); setData(undefined); setActiveRevision(value => value + 1); }
    else { setArchiveError(''); setArchive(undefined); setRetry(value => value + 1); }
  }

  async function save(action: Action, existing?: MemberPerk) {
    if (busy || !editable) return;
    setBusy(true); setError(''); setNotice('');
    try {
      let perk: MemberPerk;
      if (fixture) {
        if (action === 'create' && settings) {
          perk = { id: crypto.randomUUID().replaceAll('-', ''), title: settings.title, description: settings.description,
            requiredRoleId: settings.requiredRoleId, claimCap: settings.claimCap, claimCount: 0, createdAt: Date.now(), closedAt: null };
        } else if (existing) {
          if (action === 'restore' && atLimit) throw new Error('This server already has 30 active perks.');
          perk = { ...existing, closedAt: action === 'close' ? Date.now() : null };
        } else return;
      } else {
        const response = await fetch(path, { method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
          body: JSON.stringify({ action, id: existing?.id, closedAt: action === 'restore' ? existing?.closedAt : undefined, settings: action === 'create' ? settings : undefined }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.perk) throw new Error(result?.error ?? 'Could not save the perk.');
        perk = result.perk as MemberPerk;
      }
      if (action === 'create') setDraft(blank);
      if (!data && action === 'restore' && !fixture) {
        setActiveError('');
        setActiveRevision(value => value + 1);
      }
      setData(previous => {
        if (!previous) return previous;
        const perks = previous.perks.filter(item => item.id !== perk.id);
        if (action !== 'close') perks.push(perk);
        perks.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
        return { ...previous, perks };
      });
      if (fixture) {
        setArchive(previous => ({ perks: action === 'close' ? [perk, ...(previous?.perks ?? [])]
          : (previous?.perks ?? []).filter(item => item.id !== perk.id), nextCursor: null }));
      } else if (scope === 'archived') {
        setArchive(undefined);
        setArchiveError('');
        setArchiveRevision(value => value + 1);
      }
      setConfirmation(undefined);
      const nextNotice = action === 'create' ? fixture ? 'Fixture perk created.' : 'Perk created.'
        : action === 'close' ? 'Perk moved to the archive.' : 'Perk reopened with its original claim link and history.';
      setNotice(nextNotice);
      toast.success(nextNotice);
    } catch (failure) {
      const msg = failure instanceof Error ? failure.message : 'Could not save the perk.';
      setError(msg);
      toast.error(msg);
      setConfirmation(undefined);
    } finally { setBusy(false); }
  }

  function perkRows(perks: MemberPerk[], archived: boolean) {
    if (!perks.length) return <p className="text-sm text-muted-foreground">{archived ? 'No archived perks on this page.' : 'No active perks yet.'}</p>;
    return perks.map(perk => <article key={perk.id} className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap justify-between gap-2"><h3 className="font-medium break-words">{perk.title}</h3>
        <span className="text-sm text-muted-foreground">{archived ? 'Closed · ' : memberPerkStatus(perk) === 'full' ? 'Full · ' : ''}
          {perk.claimCount} / {perk.claimCap} claimed</span></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" aria-label={'Preview ' + perk.title} onClick={() => setPreview(perk)}>Preview</Button>
        {!archived && <Button variant="outline" size="sm" disabled={fixture} onClick={() => {
          setError('');
          if (!navigator.clipboard) { setError('Clipboard access is unavailable.'); toast.error('Clipboard access is unavailable.'); return; }
          void navigator.clipboard.writeText(new URL(memberPerkPath(guildId, perk.id), window.location.origin).href)
            .then(() => { setNotice('Claim link copied.'); toast.success('Claim link copied.'); }, () => { setError('Could not copy the claim link.'); toast.error('Could not copy the claim link.'); });
        }}>Copy claim link</Button>}
        <Button variant="ghost" size="sm" aria-label={(archived ? 'Reopen ' : 'Close ') + perk.title}
          disabled={!editable || busy} onClick={() => setConfirmation({ action: archived ? 'restore' : 'close', perk })}>
          {archived ? 'Reopen' : 'Close perk'}
        </Button>
      </div>
    </article>);
  }

  return <section className="space-y-4" aria-labelledby="member-perks-heading">
    <h2 id="member-perks-heading" className="text-xl font-semibold">Member Perks</h2>
    {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {loadError && <div role="alert" className="flex items-center gap-3 text-sm text-destructive">{loadError}
      <Button size="sm" variant="outline" onClick={refresh}>Retry</Button></div>}
    <Tabs value={scope} onValueChange={changeScope}>
      <TabsList aria-label="Perk lifecycle"><TabsTrigger value="active" disabled={busy}>Active</TabsTrigger>
        <TabsTrigger value="archived" disabled={busy}>Archive</TabsTrigger></TabsList>
      <TabsContent value="active" className="mt-3">
        {!data && !loadError && <Skeleton className="h-40" />}
        {data && <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card><CardHeader><CardTitle>New perk</CardTitle></CardHeader><CardContent>
            <form onSubmit={event => { event.preventDefault(); if (settings && editable && !busy && !roleUnverified && !atLimit) void save('create'); }}>
              <fieldset className="space-y-4" disabled={busy}>
                <div className="space-y-1.5"><Label htmlFor="perk-title">Title</Label>
                  <Input id="perk-title" maxLength={100} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></div>
                <div className="space-y-1.5"><Label htmlFor="perk-description">Description</Label>
                  <Textarea id="perk-description" maxLength={800} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></div>
                <div className="space-y-1.5"><Label htmlFor="perk-link">Private reward link</Label>
                  <Input id="perk-link" type="url" autoComplete="off" placeholder="https://…" maxLength={1024} value={draft.rewardUrl}
                    onChange={event => setDraft({ ...draft, rewardUrl: event.target.value })} /></div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <DiscordRolePicker
                      id="perk-role"
                      label="Required role"
                      allowNone
                      noneValue="none"
                      noneLabel="Any member"
                      roles={data.roles ?? []}
                      value={draft.requiredRoleId}
                      onChange={value => setDraft({ ...draft, requiredRoleId: value })}
                    />
                    {!data.roles && <p className="text-xs text-muted-foreground">Discord roles are unavailable.</p>}
                    {roleUnverified && <p className="text-xs text-muted-foreground">Select a current role or Any member.</p>}
                  </div>
                  <div className="space-y-1.5"><Label htmlFor="perk-cap">Claim limit</Label>
                    <Input id="perk-cap" type="number" min={1} max={10000} required value={draft.cap}
                      onChange={event => setDraft({ ...draft, cap: event.target.value })} /></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={!editable || !settings || roleUnverified || atLimit}>Create perk</Button>
                  <Button type="button" variant="outline" disabled={!draft.title.trim()} onClick={() => setPreview('draft')}>Preview draft</Button>
                </div>
                {atLimit && <p className="text-xs text-muted-foreground">Close one of your 30 active perks to make room.</p>}
              </fieldset>
            </form>
          </CardContent></Card>
          <Card><CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2"><CardTitle>Active perks</CardTitle>
            {!fixture && <Button size="sm" variant="ghost" disabled={busy} onClick={refresh}>Refresh counts</Button>}</CardHeader>
            <CardContent className="space-y-3">{perkRows(data.perks, false)}</CardContent></Card>
        </div>}
      </TabsContent>
      <TabsContent value="archived" className="mt-3">
        <Card><CardHeader><CardTitle>Archived perks</CardTitle></CardHeader><CardContent className="space-y-3">
          {!archive && !loadError && <Skeleton className="h-28" />}
          {archive && <>
            {perkRows(archive.perks, true)}
            <div className="flex flex-wrap gap-2">
              {cursor && <Button variant="outline" size="sm" disabled={busy} onClick={() => { setArchive(undefined); setCursor(null); }}>Latest archive page</Button>}
              {archive.nextCursor && <Button variant="outline" size="sm" disabled={busy} onClick={() => { setArchive(undefined); setCursor(archive.nextCursor); }}>Older perks</Button>}
            </div>
          </>}
        </CardContent></Card>
      </TabsContent>
    </Tabs>
    <Dialog open={Boolean(preview)} onOpenChange={open => { if (!open) setPreview(undefined); }}>
      <DialogContent className="max-h-[85dvh] overflow-auto">
        <DialogHeader><DialogTitle>Member view</DialogTitle>
          <DialogDescription>Preview for an eligible member who hasn’t claimed. This cannot claim or reveal a reward.</DialogDescription></DialogHeader>
        {previewPerk && <>
          <p className="text-xs text-muted-foreground">{previewRole} · {Number.isInteger(previewPerk.claimCap) && previewPerk.claimCap > 0
            ? previewPerk.claimCount + ' / ' + previewPerk.claimCap + ' claimed' : 'Set a valid claim limit'}</p>
          <MemberPerkCard previewOnly perk={{ title: previewPerk.title, description: previewPerk.description, eligible: true,
            claimed: false, status: preview === 'draft' ? 'open' : memberPerkStatus(previewPerk) }} />
        </>}
      </DialogContent>
    </Dialog>
    <AlertDialog open={Boolean(confirmation)} onOpenChange={open => { if (!open && !busy) setConfirmation(undefined); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{confirmation?.action === 'restore' ? 'Reopen' : 'Close'} {confirmation?.perk.title}?</AlertDialogTitle>
          <AlertDialogDescription>{confirmation?.action === 'restore'
            ? 'The original claim link will work again. Existing claims and the claim limit stay in place; eligible previous claimants can reveal the same reward.'
            : 'This stops claims and hides the reward from previous claimants. It does not revoke a reward link someone already received.'}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button type="button" disabled={busy} onClick={() => { if (confirmation) void save(confirmation.action, confirmation.perk); }}>
            {confirmation?.action === 'restore' ? 'Confirm reopen' : 'Confirm close'}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
