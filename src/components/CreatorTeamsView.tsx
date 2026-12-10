import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { creatorTeamMemberId, creatorTeamPortalPath, creatorTeamsApiPath, type CreatorTeam, type CreatorTeamDraft, type CreatorTeamWorkspace } from '../../shared/creator-teams';
import { parseCreatorFeedSource } from '../../shared/creator-feed-sources';
import { CONTENT_BUNDLE_PLATFORM_LABELS, parseContentBundleLink, type ContentBundlePlatform } from '../../shared/content-bundles';
import { queueCreatorBundle, readCreatorBundle } from '@/lib/creator-bundle-handoff';
import { buildDashboardPath } from '@/lib/routing';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

type Props = { guildId: string; csrfToken: string | null; fixture: boolean };
const fixtureTeamId = '00000000000000000000000000000001';
const mockTeams: CreatorTeam[] = [{ id: fixtureTeamId, name: 'Studio desk', contributorIds: ['100000000000000035'] }];
const mockDrafts: CreatorTeamDraft[] = [{ id: '00000000000000000000000000000002', memberId: '100000000000000035',
  title: 'New studio tour', body: 'The latest studio tour is ready to share.', url: 'https://www.youtube.com/watch?v=NewTour2026',
  status: 'pending', note: '', createdAt: 0 }];

function bundlePlatform(url: string | null | undefined): ContentBundlePlatform | null {
  if (!url || parseCreatorFeedSource(url)) return null;
  const platforms = Object.keys(CONTENT_BUNDLE_PLATFORM_LABELS) as ContentBundlePlatform[];
  return platforms.find(platform => parseContentBundleLink({ id: 'check', platform, label: 'Submitted link', url })) ?? null;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, credentials: 'same-origin' });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? 'The creator team request did not complete.');
  return result as T;
}

export function CreatorTeamsView(props: Props) {
  return <CreatorTeamsWorkspace key={props.guildId + ':' + props.fixture} {...props} />;
}

function CreatorTeamsWorkspace({ guildId, csrfToken, fixture }: Props) {
  const api = creatorTeamsApiPath(guildId);
  const bundlesPath = buildDashboardPath({ guildId, tab: 'content-bundles' });
  const [teams, setTeams] = useState<CreatorTeam[]>();
  const [selected, setSelected] = useState<string>();
  const [drafts, setDrafts] = useState<CreatorTeamDraft[]>();
  const [fixtureDrafts, setFixtureDrafts] = useState(mockDrafts);
  const [name, setName] = useState('');
  const [memberId, setMemberId] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [handoffIssue, setHandoffIssue] = useState('');
  const [retry, setRetry] = useState(0);
  const active = teams?.find(team => team.id === selected);
  const shown = fixture ? active?.id === fixtureTeamId ? fixtureDrafts : [] : drafts;
  useEffect(() => {
    const controller = new AbortController();
    const load = fixture ? Promise.resolve({ teams: mockTeams }) : requestJson<{ teams: CreatorTeam[] }>(api, { signal: controller.signal });
    void load.then(data => { if (!controller.signal.aborted) setTeams(data.teams); }, failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [api, fixture, retry]);
  useEffect(() => {
    if (!selected || fixture) return;
    const controller = new AbortController();
    void requestJson<CreatorTeamWorkspace>(api + '?review=' + selected, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setDrafts(data.drafts);
    }, failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [api, selected, fixture, retry]);

  async function mutate<T>(payload: Record<string, unknown>, simulate: () => T, update: (data: T) => void) {
    if (busy || (!fixture && !csrfToken)) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const data = fixture ? simulate() : await requestJson<T>(api, { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' }, body: JSON.stringify(payload) });
      update(data);
    } catch (failure) {
      const msg = failure instanceof Error ? failure.message : 'Could not save this change.';
      setError(msg);
      toast.error(msg);
    }
    finally { setBusy(false); }
  }
  function selectTeam(id: string) {
    if (id === selected) return;
    setSelected(id); setDrafts(undefined); setMemberId(''); setNotes({}); setError(''); setNotice(''); setHandoffIssue('');
  }
  function changeSeat(id: string, action: 'add' | 'remove') {
    if (!active || !creatorTeamMemberId(id)) return;
    void mutate({ action, teamId: active.id, memberId: id }, () => ({ memberId: id }), () => {
      setTeams(current => current?.map(team => team.id !== active.id ? team : { ...team,
        contributorIds: action === 'add' ? Array.from(new Set([...team.contributorIds, id])) : team.contributorIds.filter(member => member !== id) }));
      setMemberId('');
      const msg = action === 'add' ? 'Contributor added.' : 'Contributor access removed.';
      setNotice(msg);
      toast.success(msg);
    });
  }
  function review(draft: CreatorTeamDraft, status: 'approved' | 'returned') {
    if (!active) return;
    const note = (notes[draft.id] ?? '').trim();
    void mutate({ action: 'review', teamId: active.id, draftId: draft.id, status, note }, () => ({ status }), () => {
      const apply = (current: CreatorTeamDraft[]) => current.map(item => item.id === draft.id ? { ...item, status, note } : item);
      if (fixture) setFixtureDrafts(apply);
      else setDrafts(current => current && apply(current));
      const msg = status === 'approved' ? 'Draft approved. Nothing was published.' : 'Draft returned with feedback.';
      setNotice(msg);
      toast.success(msg);
    });
  }

  function stageBundle(event: React.MouseEvent<HTMLAnchorElement>, draft: CreatorTeamDraft) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const platform = bundlePlatform(draft.url);
    if (draft.status !== 'approved' || !draft.url || !platform) {
      event.preventDefault();
      return;
    }
    const existing = readCreatorBundle(guildId, fixture);
    if (existing && existing.link.url !== draft.url) {
      event.preventDefault();
      setHandoffIssue('Another post is waiting in Content Bundles. Use or dismiss that post first.');
      return;
    }
    if (!existing && !queueCreatorBundle(guildId, fixture, { title: draft.title, platform, url: draft.url })) {
      event.preventDefault();
      setHandoffIssue('Could not prepare the bundle. You can still start a blank draft.');
    }
  }

  return <div className="space-y-5">
    <header><h1 className="text-2xl font-semibold">Creator Teams</h1>
      <p className="text-sm text-muted-foreground">Let contributors submit drafts for review without giving them access to server settings.</p></header>
    {error && <p role="alert" className="text-sm text-destructive">{error}
      <Button variant="link" onClick={() => { setError(''); setRetry(n => n + 1); }}>Refresh</Button></p>}
    {handoffIssue && <p role="alert" className="text-sm text-destructive">{handoffIssue}{' '}
      <a className="underline" href={bundlesPath}>Open Content Bundles</a></p>}
    {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    {!teams && !error && <Skeleton className="h-36" />}
    {teams && <div className="grid items-start gap-4 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)]">
      <Card><CardHeader><CardTitle>Teams</CardTitle></CardHeader><CardContent className="space-y-4">
        {teams.length ? <ul className="space-y-1">{teams.map(team =>
          <li key={team.id}><Button variant={team.id === selected ? 'secondary' : 'ghost'} aria-pressed={team.id === selected}
            disabled={busy} className="w-full justify-start whitespace-normal text-left" onClick={() => selectTeam(team.id)}>{team.name}</Button></li>)}</ul>
          : <p className="text-sm text-muted-foreground">No creator teams yet.</p>}
        <form className="space-y-2" onSubmit={event => {
          event.preventDefault();
          if (!name.trim()) return;
          const draftName = name.trim();
          void mutate({ action: 'create', name: draftName },
            () => ({ team: { id: crypto.randomUUID().replaceAll('-', ''), name: draftName, contributorIds: [] } }),
            data => { setTeams(current => [...(current ?? []), data.team]); selectTeam(data.team.id); setName(''); });
        }}>
          <Label htmlFor="creator-team-name">Team name</Label>
          <Input id="creator-team-name" maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Studio desk" />
          <Button type="submit" disabled={busy || !name.trim()}>Create team</Button>
        </form>
      </CardContent></Card>
      {active && <div className="min-w-0 space-y-4">
        <Card><CardHeader><CardTitle>Contributors</CardTitle></CardHeader><CardContent className="space-y-3">
          <form className="space-y-2" onSubmit={event => { event.preventDefault(); changeSeat(memberId.trim(), 'add'); }}>
            <Label htmlFor="creator-team-discord-member">Discord member ID</Label>
            <div className="flex flex-wrap gap-2">
              <Input id="creator-team-discord-member" className="min-w-40 flex-1" inputMode="numeric" maxLength={24} value={memberId} onChange={e => setMemberId(e.target.value)} />
              <Button type="submit" disabled={busy || !creatorTeamMemberId(memberId.trim())}>Add contributor</Button>
            </div>
          </form>
          {active.contributorIds.length > 0 && <ul className="space-y-2">{active.contributorIds.map(id => <li className="flex flex-wrap items-center gap-2" key={id}>
            <code className="text-sm">{id}</code><Button variant="ghost" size="sm" disabled={busy} aria-label={'Remove contributor ' + id} onClick={() => changeSeat(id, 'remove')}>Remove</Button></li>)}</ul>}
          <Button variant="outline" onClick={() => {
            if (fixture) { setNotice('Fixture link. No live team was created.'); return; }
            void navigator.clipboard.writeText(window.location.origin + creatorTeamPortalPath(guildId, active.id))
              .then(() => { setNotice('Contributor link copied.'); toast.success('Contributor link copied.'); }, () => { setError('Could not copy the link.'); toast.error('Could not copy the link.'); });
          }}>Copy contributor link</Button>
          {!fixture && <a className="ml-3 text-sm underline" href={creatorTeamPortalPath(guildId, active.id)} target="_blank" rel="noreferrer">Open contributor page</a>}
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Draft review</CardTitle></CardHeader><CardContent className="space-y-4">
          {!shown && !error && <Skeleton className="h-24" />}
          {shown?.length === 0 && <p className="text-sm text-muted-foreground">No drafts yet.</p>}
          {shown?.map(draft => <article key={draft.id} className="space-y-2 rounded-lg border p-3">
            <h2 className="break-words font-medium">{draft.title}</h2>
            <p className="text-sm capitalize text-muted-foreground">{draft.status} · {draft.memberId}</p>
            <p className="break-words whitespace-pre-wrap text-sm">{draft.body}</p>
            {draft.url && <a href={draft.url} target="_blank" rel="noopener noreferrer" className="text-sm underline">Open submitted link</a>}
            {draft.note && <p className="break-words whitespace-pre-wrap text-sm text-muted-foreground">{draft.note}</p>}
            {draft.status === 'pending' ? <div className="space-y-2">
              <Label htmlFor={'creator-review-note-' + draft.id}>Review note</Label>
              <Textarea id={'creator-review-note-' + draft.id} maxLength={500} value={notes[draft.id] ?? ''} onChange={e => setNotes(current => ({ ...current, [draft.id]: e.target.value }))} />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy} onClick={() => review(draft, 'approved')}>Approve</Button>
                <Button size="sm" variant="outline" disabled={busy || !(notes[draft.id] ?? '').trim()} onClick={() => review(draft, 'returned')}>Return with feedback</Button>
              </div>
            </div> : draft.status === 'approved' && <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => {
                void navigator.clipboard.writeText([draft.title, draft.body, draft.url].filter(Boolean).join('\n\n'))
                  .then(() => setNotice('Approved draft copied.'), () => setError('Could not copy the draft.'));
              }}>Copy approved draft</Button>
              {bundlePlatform(draft.url) && <Button size="sm" variant="outline" asChild>
                <a href={bundlesPath} onClick={(event) => stageBundle(event, draft)}>Prepare Content Bundle</a>
              </Button>}
            </div>}
          </article>)}
        </CardContent></Card>
      </div>}
    </div>}
  </div>;
}
