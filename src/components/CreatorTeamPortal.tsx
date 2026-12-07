import { useEffect, useRef, useState } from 'react';
import { creatorTeamPortalPath, creatorTeamsApiPath, parseCreatorTeamDraft, type CreatorTeamWorkspace } from '../../shared/creator-teams';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

const blank = { title: '', body: '', url: '' };
export function CreatorTeamPortal({ guildId, teamId }: { guildId: string; teamId: string }) {
  const api = creatorTeamsApiPath(guildId, teamId);
  const [data, setData] = useState<CreatorTeamWorkspace>();
  const [draft, setDraft] = useState(blank);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [signin, setSignin] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ payload: string; id: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const normalized = parseCreatorTeamDraft(draft);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch(api, { signal: controller.signal, credentials: 'same-origin' });
      if (controller.signal.aborted) return;
      if (response.status === 401) { setSignin(true); return; }
      if (!response.ok) throw new Error('This creator team is unavailable.');
      const json = await response.json() as CreatorTeamWorkspace;
      if (!controller.signal.aborted) setData(json);
    }
    void load().catch(() => { if (!controller.signal.aborted) setError('This creator team is unavailable.'); });
    return () => controller.abort();
  }, [api, retry]);

  async function submit() {
    if (!data?.csrfToken || !normalized || busy) return;
    setBusy(true); setNotice(''); setError('');
    const payload = JSON.stringify(normalized);
    const id = pending.current?.payload === payload ? pending.current.id : crypto.randomUUID().replaceAll('-', '');
    pending.current = { payload, id };
    try {
      const response = await fetch(api, { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': data.csrfToken }, body: JSON.stringify({ id, ...normalized }) });
      const value = await response.json().catch(() => null);
      if (!response.ok || value?.id !== id) throw new Error(value?.error ?? 'Could not confirm the submission.');
      pending.current = null;
      setDraft(blank);
      setNotice('Draft submitted for review.');
      setRetry(n => n + 1);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not confirm the submission.'); }
    finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-2xl space-y-4 p-4 pt-12 sm:p-8">
    <h1 className="text-2xl font-semibold">{data?.name ?? 'Creator team'}</h1>
    {signin && <Button asChild><a href={'/api/auth/login?' + new URLSearchParams({ returnTo: creatorTeamPortalPath(guildId, teamId) })}>Sign in with Discord</a></Button>}
    {error && <p role="alert" className="text-sm text-destructive">{error}
      {!data && <Button variant="link" onClick={() => { setError(''); setRetry(n => n + 1); }}>Try again</Button>}</p>}
    {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    {!data && !error && !signin && <Skeleton className="h-40" />}
    {data && <>
      <Card><CardHeader><CardTitle>Submit a draft</CardTitle></CardHeader><CardContent>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); void submit(); }}>
          <div className="space-y-1"><Label htmlFor="team-draft-title">Title</Label><Input id="team-draft-title" value={draft.title} maxLength={100} onChange={e => setDraft(p => ({ ...p, title: e.target.value }))} /></div>
          <div className="space-y-1"><Label htmlFor="team-draft-body">Message</Label><Textarea id="team-draft-body" value={draft.body} maxLength={1800} onChange={e => setDraft(p => ({ ...p, body: e.target.value }))} /></div>
          <div className="space-y-1"><Label htmlFor="team-draft-url">Content link (optional)</Label><Input id="team-draft-url" type="url" value={draft.url} maxLength={500} onChange={e => setDraft(p => ({ ...p, url: e.target.value }))} placeholder="https://" /></div>
          <Button type="submit" disabled={busy || !normalized || !data.csrfToken}>Submit for review</Button>
        </form>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Your drafts</CardTitle></CardHeader><CardContent className="space-y-3">
        {data.drafts.length === 0 && <p className="text-sm text-muted-foreground">No submissions yet.</p>}
        {data.drafts.map(item => <article className="space-y-1 rounded-lg border p-3" key={item.id}>
          <h2 className="break-words font-medium">{item.title}</h2>
          <p className="text-sm capitalize text-muted-foreground">{item.status}</p>
          <p className="break-words whitespace-pre-wrap text-sm">{item.body}</p>
          {item.note && <p className="break-words whitespace-pre-wrap text-sm text-muted-foreground">{item.note}</p>}
        </article>)}
      </CardContent></Card>
    </>}
  </main>;
}
