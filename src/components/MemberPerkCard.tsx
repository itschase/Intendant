import type { ReactNode } from 'react';
import type { MemberPerkPreview } from '../../shared/member-perks';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type Props = {
  perk?: MemberPerkPreview;
  busy?: boolean;
  reward?: string;
  previewOnly?: boolean;
  onClaim?: () => void;
  children?: ReactNode;
};

export function MemberPerkCard({ perk, busy, reward, previewOnly, onClaim, children }: Props) {
  const canClaim = perk?.eligible && (perk.status === 'open' || (perk.claimed && perk.status === 'full'));
  return <Card className="w-full">
    <CardHeader><CardTitle className="break-words">{perk?.title || 'Member perk'}</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      {children}
      {perk?.description && <p className="break-words whitespace-pre-wrap text-sm text-muted-foreground">{perk.description}</p>}
      {reward && !previewOnly ? <div className="space-y-2">
        <p role="status" className="text-sm text-muted-foreground">Claim confirmed.</p>
        <Button asChild><a href={reward} target="_blank" rel="noopener noreferrer">Open reward on {new URL(reward).hostname}</a></Button>
      </div> : canClaim ? (
        <Button type="button" disabled={previewOnly || busy} onClick={previewOnly ? undefined : onClaim}>
          {busy ? 'Checking…' : perk.claimed ? 'Show reward link' : 'Claim perk'}
        </Button>
      ) : perk && <p className="text-sm text-muted-foreground">This perk is no longer accepting claims.</p>}
    </CardContent>
  </Card>;
}
