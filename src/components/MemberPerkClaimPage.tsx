import { useEffect, useState } from 'react';
import { memberPerkPath, memberPerksApiPath, safeRewardUrl, type MemberPerkPreview } from '../../shared/member-perks';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

type ClaimState = { perk: MemberPerkPreview; csrfToken: string };
export function MemberPerkClaimPage({ guildId, perkId }: { guildId: string; perkId: string }) {
  const path = memberPerksApiPath(guildId, perkId);
  const [data, setData] = useState<ClaimState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [signin, setSignin] = useState(false);
  const [reward, setReward] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch(path, { signal: controller.signal, credentials: 'same-origin' });
      if (controller.signal.aborted) return;
      if (response.status === 401) { setSignin(true); return; }
      if (!response.ok) throw new Error('This perk is unavailable.');
      const value = await response.json() as ClaimState;
      if (!controller.signal.aborted) setData(value);
    }
    void load().catch(() => { if (!controller.signal.aborted) setError('This perk is unavailable.'); });
    return () => controller.abort();
  }, [path]);

  async function claim() {
    if (!data || busy) return;
    setBusy(true); setError('');
    try {
      const response = await fetch(path, { method: 'POST', credentials: 'same-origin',
        headers: { 'X-CSRF-Token': data.csrfToken } });
      const value = await response.json().catch(() => null);
      const url = safeRewardUrl(value?.rewardUrl);
      if (!response.ok || !url) throw new Error(value?.error ?? 'Could not claim this perk.');
      setReward(url);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not claim this perk.'); }
    finally { setBusy(false); }
  }

  return <main className="mx-auto flex min-h-screen max-w-lg items-center p-5">
    <Card className="w-full"><CardHeader><CardTitle>{data?.perk.title ?? 'Member perk'}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {!data && !error && !signin && <Skeleton className="h-28" />}
        {signin && <Button asChild><a href={'/api/auth/login?' + new URLSearchParams({ returnTo: memberPerkPath(guildId, perkId) })}>Sign in with Discord</a></Button>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {data?.perk.description && <p className="break-words whitespace-pre-wrap text-sm text-muted-foreground">{data.perk.description}</p>}
        {reward ? <div className="space-y-2">
          <p role="status" className="text-sm text-muted-foreground">Claim confirmed.</p>
          <Button asChild><a href={reward} target="_blank" rel="noopener noreferrer">Open reward on {new URL(reward).hostname}</a></Button>
        </div> : data && (data.perk.status === 'open' || (data.perk.claimed && data.perk.status === 'full')) ? (
          <Button disabled={busy} onClick={() => void claim()}>{busy ? 'Checking…' : data.perk.claimed ? 'Show reward link' : 'Claim perk'}</Button>
        ) : data && <p className="text-sm text-muted-foreground">This perk is no longer accepting claims.</p>}
      </CardContent>
    </Card>
  </main>;
}
