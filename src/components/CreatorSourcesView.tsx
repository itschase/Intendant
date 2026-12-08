import { useEffect, useMemo, useState } from 'react';
import type { CreatorHubResponse } from '../../shared/creator-hub';
import type { SocialWorkspaceResponse } from '../../shared/types';
import type { IntendantAdapter } from '@/lib/data-adapter';
import { collectCreatorSources, reviewCreatorSource, saveCreatorSourceDraft, type CreatorSourceFilter } from '@/lib/creator-sources';
import { fixtureHubs, sampleHub } from '@/lib/creator-hub-fixture';
import { readGuildWithRetry } from '@/lib/guild-read-retry';
import { buildDashboardPath } from '@/lib/routing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CreatorSourceEvidence } from '@/components/CreatorSourceEvidence';
import { creatorAlertEvidence, creatorHubEvidence } from '@/lib/creator-source-operations';
import { StatusBadge } from '@/components/StatusBadge';
import { socialPlatformColor } from '../../shared/social-platform-colors';

type Props = { guildId: string; isFixture?: boolean; filterView?: Filter; onFilterView?: (view: Filter) => void; adapter: Pick<IntendantAdapter, 'getSocialWorkspace'>; onPrepare?: (surface: 'creator-hub' | 'social') => void };
type Data = { hub: CreatorHubResponse | null; social: SocialWorkspaceResponse | null; loadedAt: number };
type Filter = CreatorSourceFilter | 'attention';
const filters: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All sources' },
  { key: 'ready-alert', label: 'Ready for an alert' },
  { key: 'ready-hub', label: 'Ready for Hub' },
  { key: 'configured', label: 'In both' },
  { key: 'attention', label: 'Needs attention' },
  { key: 'review', label: 'Review overlaps' },
];

export function CreatorSourcesView(props: Props) {
  return <GuildSourceLibrary key={props.guildId + ':' + !!props.isFixture} {...props} />;
}

function GuildSourceLibrary({ guildId, isFixture, adapter, filterView, onFilterView, onPrepare }: Props) {
  const [data, setData] = useState<Data | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [localFilter, setLocalFilter] = useState<Filter>('all');
  const filter = filterView ?? localFilter;
  const setFilter = onFilterView ?? setLocalFilter;
  const [error, setError] = useState<string | null>(null);
  const hubPath = buildDashboardPath({ guildId, tab: 'creator-hub' });
  const socialPath = buildDashboardPath({ guildId, tab: 'social' });

  function reload() {
    setData(null); setError(null); setLoadAttempt(n => n + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    const hubPromise = isFixture ? Promise.resolve(fixtureHubs.get(guildId) ?? sampleHub)
      : readGuildWithRetry('/api/guilds/' + encodeURIComponent(guildId) + '/creator-hub',
        response => response.json() as Promise<CreatorHubResponse>,
        (path, init) => fetch(path, { ...init, signal: controller.signal }))
        .catch(() => null);
    const socialPromise = adapter.getSocialWorkspace(guildId)
      .then(workspace => workspace.guild.id === guildId ? workspace : null).catch(() => null);
    void Promise.all([hubPromise, socialPromise]).then(([hub, social]) => {
      if (!controller.signal.aborted) setData({ hub, social, loadedAt: Date.now() });
    });
    return () => controller.abort();
  }, [guildId, isFixture, adapter, loadAttempt]);

  const allEntries = useMemo(() => {
    if (!data) return [];
    const hub = data.hub?.hub ?? null;
    const social = data.social;
    const alerts = new Map(social?.rules.filter(rule => rule.guildId === guildId).map(rule => [rule.id, rule]));
    return collectCreatorSources(hub, social).map(entry => {
      const hubEvidence = creatorHubEvidence(entry, data.hub?.refresh, data.loadedAt);
      const alertEvidence = new Map(entry.alerts.flatMap(alert => {
        const rule = alerts.get(alert.id);
        return social && rule ? [[alert.id, creatorAlertEvidence(rule, social, data.loadedAt)] as const] : [];
      }));
      const review = reviewCreatorSource(entry, hub, social);
      const matchingFilters = new Set<Filter>(review.filters);
      if (hubEvidence?.state === 'attention' || [...alertEvidence.values()].some(row => row.state === 'attention')) matchingFilters.add('attention');
      return { entry, review, hubEvidence, alertEvidence, matchingFilters };
    });
  }, [data, guildId]);
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const entries = allEntries.filter(({ entry, matchingFilters }) => matchingFilters.has(filter) && terms.every(term =>
    [entry.name, entry.platform, entry.address, ...entry.alerts.flatMap(alert => [alert.name, alert.channelName])]
      .some(value => value?.toLowerCase().includes(term))));

  function stage(event: React.MouseEvent<HTMLAnchorElement>, surface: 'creator-hub' | 'social', url: string) {
    // A prefilled draft is deliberately same-tab. Opening the link another way just opens the workspace.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!saveCreatorSourceDraft(guildId, surface, url)) {
      event.preventDefault();
      setError(`Could not prefill the draft. Open ${surface === 'creator-hub' ? 'Creator Hub' : 'Social Alerts'} to use any profile already waiting there.`);
    } else if (onPrepare) {
      event.preventDefault();
      onPrepare(surface);
    }
  }

  return <section className="space-y-5" aria-labelledby="creator-sources-title">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <h1 id="creator-sources-title" className="text-2xl font-semibold tracking-tight">Creator Sources</h1>
        <p className="text-sm text-muted-foreground">Reuse a configured profile. Creator Hub updates one message; Social Alerts sends new notifications.</p>
      </div>
      {data?.hub && data.social && <Button type="button" size="sm" variant="outline" onClick={reload}>Reload source status</Button>}
    </header>
    {!data ? <p role="status" className="text-sm text-muted-foreground">Loading configured sources.</p> : null}
    {data && (!data.hub || !data.social) ? <div className="flex flex-wrap items-center gap-3">
      <p role="status" className="text-sm text-muted-foreground">{!data.hub && !data.social ? 'Could not load configured sources.' : (data.hub ? 'Social Alerts' : 'Creator Hub') + ' could not be loaded. Showing sources that are available.'}</p>
      <Button size="sm" variant="outline" onClick={reload}>Retry</Button>
    </div> : null}
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    {allEntries.length > 0 && <div className="space-y-2">
      <Input className="max-w-md" type="search" aria-label="Search creator sources" placeholder="Search sources, alerts, or channels" value={search} onChange={event => setSearch(event.target.value)} />
      <div role="group" aria-label="Filter creator sources" className="flex flex-wrap gap-2">
        {filters.map(({ key, label }) => <Button key={key} size="sm" variant={filter === key ? 'secondary' : 'outline'}
          aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} <span className="text-muted-foreground">{allEntries.filter(row => row.matchingFilters.has(key)).length}</span></Button>)}
      </div>
    </div>}
    {!entries.length && allEntries.length ? <p className="text-sm text-muted-foreground">No sources match this selection.</p> : null}
    {!allEntries.length && data?.hub && data.social ? <div className="space-y-3 rounded-lg border bg-card p-4">
      <p className="text-sm text-muted-foreground">No sources yet. Add a profile in Creator Hub or create an alert to see it here.</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline"><a href={hubPath}>Open Creator Hub</a></Button>
        <Button asChild variant="outline"><a href={socialPath}>Open Social Alerts</a></Button>
      </div>
    </div> : null}
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {entries.map(({ entry, review, hubEvidence, alertEvidence }) => {
        const profile = entry.profileUrl;
        return <article key={entry.key} aria-label={entry.platform + ': ' + entry.name} className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
          <header className="space-y-1">
            <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: socialPlatformColor(entry.platform) }} />{entry.platform}</p>
            <h2 className="font-semibold break-words">{entry.name}</h2>
            {entry.address && <p className="break-all text-xs text-muted-foreground">{entry.address}</p>}
          </header>
          <div className="flex flex-wrap items-center gap-2">
            {entry.hubMode ? <Button variant="outline" size="sm" asChild><a href={hubPath}>Open Hub ({entry.hubMode})</a></Button>
              : null}
            {profile && review.readyHub ? <Button variant="outline" size="sm" asChild><a href={hubPath} onClick={event => stage(event, 'creator-hub', profile)}>{entry.hubMode === 'extra link' ? 'Feature in Hub' : 'Prepare Hub profile'}</a></Button> : null}
            {profile && review.readyAlert ? <Button variant="outline" size="sm" asChild><a href={socialPath} onClick={event => stage(event, 'social', profile)}>Prepare alert</a></Button> : null}
          </div>
          {hubEvidence && <CreatorSourceEvidence title="Hub feed" observation={hubEvidence} />}
          {entry.alerts.length > 0 ? <ul className="space-y-2 border-t pt-2" aria-label="Existing alerts">
            {entry.alerts.map(alert => <li key={alert.id} className="space-y-1 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a className="min-w-0 break-words font-medium underline underline-offset-2" href={buildDashboardPath({ guildId, tab: 'social', ruleId: alert.id })}>{alert.name}{alert.channelName ? ' · #' + alert.channelName : ''}</a>
                <StatusBadge tone={alert.enabled ? 'success' : 'warning'} label={alert.enabled ? 'Enabled' : 'Paused'} />
              </div>
              <p className="break-words text-xs text-muted-foreground">{alert.events.map(event => event.label).join(', ')}
                {alert.threadId && ' · Thread ' + alert.threadId}</p>
              {alertEvidence.has(alert.id) && <CreatorSourceEvidence title="Social alert" observation={alertEvidence.get(alert.id)!} />}
              {review.overlap.has(alert.id) &&
                <p className="text-xs text-muted-foreground">Repeats {review.overlap.get(alert.id)?.join(', ')} at the same destination as another enabled alert.</p>}
            </li>)}
          </ul> : null}
          {entry.hubCount > 1 && <p className="text-xs text-muted-foreground">This exact profile is saved {entry.hubCount} times in Creator Hub.</p>}
          {review.note && <p className="text-xs text-muted-foreground">{review.note}</p>}
        </article>;
      })}
    </div>
  </section>;
}
