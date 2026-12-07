import { useEffect, useState } from 'react';
import { memberPerkPath, memberPerksApiPath, parseMemberPerkSettings, type MemberPerk } from '../../shared/member-perks';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

type Data = { perks: MemberPerk[]; roles: { id: string; name: string }[] | null };
type Props = { guildId: string; csrfToken: string | null; fixture: boolean };
const blank = { title: '', description: '', requiredRoleId: 'none', rewardUrl: '', cap: '25' };

export function MemberPerksView(props: Props) {
  return <MemberPerksWorkspace key={props.guildId} {...props} />;
}

function MemberPerksWorkspace({ guildId, csrfToken, fixture }: Props) {
  const path = memberPerksApiPath(guildId);
  const [draft, setDraft] = useState(blank);
  const [data, setData] = useState<Data>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      if (fixture) return { perks: [], roles: [{ id: '100000000000000001', name: 'Member' }] };
      const response = await fetch(path, { signal: controller.signal, credentials: 'same-origin' });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? 'Could not load member perks.');
      return result as Data;
    };
    void load().then(next => { if (!controller.signal.aborted) setData(next); }, failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load member perks.');
    });
    return () => controller.abort();
  }, [fixture, path, retry]);
  const settings = parseMemberPerkSettings({ ...draft, requiredRoleId: draft.requiredRoleId === 'none' ? null : draft.requiredRoleId, claimCap: Number(draft.cap) });
  const editable = Boolean(csrfToken) || fixture;

  async function save(action: 'create' | 'close', id?: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      let perk: MemberPerk;
      if (fixture) {
        if (action === 'create' && settings) {
          perk = { id: crypto.randomUUID().replaceAll('-', ''), title: settings.title, description: settings.description,
            requiredRoleId: settings.requiredRoleId, claimCap: settings.claimCap, claimCount: 0, createdAt: Date.now(), closedAt: null };
        } else {
          const existing = data?.perks.find(item => item.id === id);
          if (!existing) return;
          perk = { ...existing, closedAt: Date.now() };
        }
      } else {
        const response = await fetch(path, { method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
          body: JSON.stringify({ action, id, settings: action === 'create' ? settings : undefined }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.perk) throw new Error(result?.error ?? 'Could not save the perk.');
        perk = result.perk as MemberPerk;
      }
      if (action === 'create') setDraft(blank);
      setData(previous => previous && { ...previous, perks: [perk, ...previous.perks.filter(item => item.id !== perk.id)] });
      setNotice(action === 'create' ? fixture ? 'Fixture perk created.' : 'Perk created.' : 'Perk closed.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the perk.');
    } finally { setBusy(false); }
  }

  return <section className="space-y-4" aria-labelledby="member-perks-heading">
    <h2 id="member-perks-heading" className="text-xl font-semibold">Member Perks</h2>
    {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    {error && <div role="alert" className="flex items-center gap-3 text-sm text-destructive">{error}
      {!data && <Button size="sm" variant="outline" onClick={() => { setError(''); setRetry(value => value + 1); }}>Retry</Button>}</div>}
    {!data && !error && <Skeleton className="h-40" />}
    {data && <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card><CardHeader><CardTitle>New perk</CardTitle></CardHeader><CardContent>
        <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (settings && editable && !busy) void save('create'); }}>
          <div className="space-y-1.5"><Label htmlFor="perk-title">Title</Label>
            <Input id="perk-title" maxLength={100} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="perk-description">Description</Label>
            <Textarea id="perk-description" maxLength={800} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="perk-link">Private reward link</Label>
            <Input id="perk-link" type="url" autoComplete="off" placeholder="https://…" maxLength={1024} value={draft.rewardUrl}
              onChange={event => setDraft({ ...draft, rewardUrl: event.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="perk-role">Required role</Label>
              <Select value={draft.requiredRoleId} onValueChange={value => setDraft({ ...draft, requiredRoleId: value })}>
                <SelectTrigger id="perk-role" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Any member</SelectItem>
                  {data.roles?.map(role => <SelectItem key={role.id} value={role.id}>{role.name}</SelectItem>)}</SelectContent>
              </Select>
              {!data.roles && <p className="text-xs text-muted-foreground">Discord roles are unavailable.</p>}</div>
            <div className="space-y-1.5"><Label htmlFor="perk-cap">Claim limit</Label>
              <Input id="perk-cap" type="number" min={1} max={10000} required value={draft.cap}
                onChange={event => setDraft({ ...draft, cap: event.target.value })} /></div>
          </div>
          <Button type="submit" disabled={!editable || !settings || busy}>Create perk</Button>
        </form>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Perks</CardTitle></CardHeader><CardContent className="space-y-3">
        {!data.perks.length && <p className="text-sm text-muted-foreground">No perks yet.</p>}
        {data.perks.map(perk => <div key={perk.id} className="space-y-2 rounded-md border p-3">
          <div className="flex flex-wrap justify-between gap-2"><h3 className="font-medium break-words">{perk.title}</h3>
            <span className="text-sm text-muted-foreground">{perk.closedAt ? 'Closed' : `${perk.claimCount} / ${perk.claimCap} claimed`}</span></div>
          {!perk.closedAt && <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={fixture} onClick={() => {
              setError('');
              void navigator.clipboard.writeText(new URL(memberPerkPath(guildId, perk.id), window.location.origin).href)
                .then(() => setNotice('Claim link copied.'), () => setError('Could not copy the claim link.'));
            }}>Copy claim link</Button>
            <Button variant="ghost" size="sm" disabled={!editable || busy} onClick={() => void save('close', perk.id)}>Close perk</Button>
          </div>}
        </div>)}
      </CardContent></Card>
    </div>}
  </section>;
}
