import { useEffect, useRef, useState } from 'react';
import { OperatorRunbooks } from './OperatorRunbooks';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { campaignBriefsKey, readCampaignBriefs } from '@/lib/campaign-briefs';
import { operatorReviewKey, readParkedReviews, reviewGroups, reviewItems, writeParkedReview, type ReviewGroup, type ReviewItem } from '@/lib/operator-review';
import type { GuildIssue } from '../../shared/types';

type Props = {
  guildId: string; accountId?: string; isFixture: boolean; issues?: GuildIssue[];
  onOpen: (item: ReviewItem) => void;
  onOpenDiagnostics: () => void;
  onOpenCampaigns: () => void;
};

export function OperatorReviewView(props: Props) {
  const { guildId, accountId, isFixture, issues, onOpen, onOpenDiagnostics, onOpenCampaigns } = props;
  const key = operatorReviewKey(guildId, accountId, isFixture);
  const scope = { guildId, accountId, isFixture };
  const campaignKey = campaignBriefsKey(scope);
  const [parked, setParked] = useState(() => readParkedReviews(key));
  const [briefs, setBriefs] = useState(() => readCampaignBriefs(scope));
  const [showParked, setShowParked] = useState(false);
  const [showRunbooks, setShowRunbooks] = useState(false);
  const [source, setSource] = useState<'all' | ReviewItem['kind']>('all');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const reviewTab = useRef<HTMLButtonElement>(null);
  const laterTab = useRef<HTMLButtonElement>(null);
  const allSourcesButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setParked(readParkedReviews(key));
      if (event.key === campaignKey || event.key === null) setBriefs(readCampaignBriefs({ guildId, accountId, isFixture }));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [guildId, accountId, isFixture, key, campaignKey]);

  const items = reviewItems(guildId, issues, briefs);
  const later = items.filter(item => parked.includes(item.id));
  const ready = items.filter(item => !parked.includes(item.id));
  const scopeItems = showParked ? later : ready;
  const visible = scopeItems.filter(item => source === 'all' || item.kind === source);

  function move(item: ReviewItem) {
    const next = writeParkedReview(key, item.id, !showParked);
    if (!next) { setError('This browser could not save the change.'); return; }
    setParked(next);
    setError('');
    setStatus(showParked ? 'Returned to Review.' : 'Moved to Later.');
    (showParked ? laterTab : reviewTab).current?.focus();
  }

  return <section className="space-y-5" aria-labelledby="operator-review-title">
    <header className="space-y-1">
      <h1 id="operator-review-title" className="text-balance text-2xl font-semibold">Review Queue</h1>
      <p className="text-pretty text-sm text-muted-foreground">Pick up saved campaign briefs or follow up on the server’s last loaded diagnostics.</p>
    </header>
    <div role="group" aria-label="Review Queue sections" className="flex flex-wrap gap-2">
      <Button ref={reviewTab} variant={!showRunbooks && !showParked ? 'secondary' : 'outline'} aria-pressed={!showRunbooks && !showParked} onClick={() => { setShowRunbooks(false); setShowParked(false); }}>Review <span className="tabular-nums">{ready.length}</span></Button>
      <Button ref={laterTab} variant={!showRunbooks && showParked ? 'secondary' : 'outline'} aria-pressed={!showRunbooks && showParked} onClick={() => { setShowRunbooks(false); setShowParked(true); }}>Later <span className="tabular-nums">{later.length}</span></Button>
      <Button variant={showRunbooks ? 'secondary' : 'outline'} aria-pressed={showRunbooks} onClick={() => setShowRunbooks(true)}>Runbooks</Button>
    </div>
    <div hidden={!showRunbooks}><OperatorRunbooks key={key ?? 'unavailable'} storageKey={key ? key + ':runbooks' : null} /></div>
    <div hidden={showRunbooks} className="space-y-4">
      {items.length > 0 && <div role="group" aria-label="Filter review items" className="flex flex-wrap gap-2">
        {(['all', 'diagnostic', 'campaign'] as const).map(filter => <Button key={filter} ref={filter === 'all' ? allSourcesButton : undefined} size="sm"
          variant={source === filter ? 'secondary' : 'ghost'} aria-pressed={source === filter} onClick={() => { setSource(filter); setStatus(''); }}>
          {filter === 'all' ? 'All sources' : filter === 'diagnostic' ? 'Diagnostics' : 'Campaign briefs'}
        </Button>)}
      </div>}
      <p role="status" className="sr-only">{status || (scopeItems.length > 0 ? visible.length + (visible.length === 1 ? ' item shown' : ' items shown') : '')}</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {visible.length ? <div className="space-y-4">
        {(Object.entries(reviewGroups) as [ReviewGroup, string][]).map(([group, label]) => {
          const rows = visible.filter(item => item.group === group);
          return rows.length > 0 && <section key={group} aria-labelledby={'operator-review-group-' + group} className="space-y-2">
            <h2 id={'operator-review-group-' + group} className="text-balance text-sm font-semibold">{label}</h2>
            <ul aria-label={label} className="divide-y rounded-lg border bg-card">
              {rows.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <Badge variant="secondary">{item.kind === 'campaign' ? 'Campaign brief' : 'Diagnostics'}</Badge>
                  <h3 className="break-words text-sm font-medium">{item.title}</h3>
                  <p className="text-pretty text-xs text-muted-foreground">{item.detail}{item.date && <>
                    {' · '}{item.timing && <>{item.timing + ': '}</>}<time dateTime={item.date} className="tabular-nums">{item.date}</time>
                  </>}</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="outline" size="sm" aria-label={'Open ' + item.title} onClick={() => onOpen(item)}>Open</Button>
                  <Button variant="ghost" size="sm" disabled={!key} aria-label={(showParked ? 'Return ' : 'Park ') + item.title} onClick={() => move(item)}>
                    {showParked ? 'Return' : 'Later'}
                  </Button>
                </div>
              </li>)}
            </ul>
          </section>;
        })}
      </div> : <div className="space-y-3 rounded-lg border bg-card p-4">
        <p className="text-sm">{scopeItems.length ? 'No items match this source.' : showParked ? 'Nothing set aside.' : 'Nothing queued for review.'}</p>
        <Button variant="outline" size="sm" onClick={scopeItems.length ? () => { setSource('all'); setStatus(''); allSourcesButton.current?.focus(); } : showParked ? () => setShowParked(false) : onOpenCampaigns}>
          {scopeItems.length ? 'Show all sources' : showParked ? 'Back to review' : 'Open Campaign Briefs'}
        </Button>
      </div>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{issues ? 'Up to six loaded diagnostics are shown.' : 'Diagnostics have not been loaded for this server.'}</span>
        <Button size="sm" variant="link" className="h-auto p-0" onClick={onOpenDiagnostics}>Open Diagnostics</Button>
        {briefs === null && <span>Saved briefs are unavailable in this browser.</span>}
        {later.length > 0 && <span>Later is saved only in this browser.</span>}
      </div>
    </div>
  </section>;
}
