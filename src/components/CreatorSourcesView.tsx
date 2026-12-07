import { useEffect, useMemo, useState } from 'react';
import type { CreatorHub, CreatorHubResponse } from '../../shared/creator-hub';
import type { SocialWorkspaceResponse } from '../../shared/types';
import type { IntendantAdapter } from '@/lib/data-adapter';
import { alertProviderForProfile, collectCreatorSources, saveCreatorSourceDraft } from '@/lib/creator-sources';
import { fixtureHubs, sampleHub } from '@/lib/creator-hub-fixture';
import { readGuildWithRetry } from '@/lib/guild-read-retry';
import { buildDashboardPath } from '@/lib/routing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/StatusBadge';

type Props = { guildId: string; isFixture?: boolean; adapter: Pick<IntendantAdapter, 'getSocialWorkspace'> };
type Data = { hub: CreatorHub | null; social: SocialWorkspaceResponse | null };

export function CreatorSourcesView(props: Props) {
  return <GuildSourceLibrary key={props.guildId + ':' + !!props.isFixture} {...props} />;
}

function GuildSourceLibrary({ guildId, isFixture, adapter }: Props) {
  const [data, setData] = useState<Data | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const hubPath = buildDashboardPath({ guildId, tab: 'creator-hub' });
  const socialPath = buildDashboardPath({ guildId, tab: 'social' });

  useEffect(() => {
    const controller = new AbortController();
    const hubPromise = isFixture ? Promise.resolve((fixtureHubs.get(guildId) ?? sampleHub).hub)
      : readGuildWithRetry('/api/guilds/' + encodeURIComponent(guildId) + '/creator-hub',
        response => response.json() as Promise<CreatorHubResponse>,
        (path, init) => fetch(path, { ...init, signal: controller.signal }))
        .then(response => response.hub).catch(() => null);
    const socialPromise = adapter.getSocialWorkspace(guildId)
      .then(workspace => workspace.guild.id === guildId ? workspace : null).catch(() => null);
    void Promise.all([hubPromise, socialPromise]).then(([hub, social]) => {
      if (!controller.signal.aborted) setData({ hub, social });
    });
    return () => controller.abort();
  }, [guildId, isFixture, adapter, loadAttempt]);

  const allEntries = useMemo(() => collectCreatorSources(data?.hub ?? null, data?.social ?? null), [data]);
  const entryQuery = search.trim().toLowerCase();
  const entries = entryQuery ? allEntries.filter(entry =>
    [entry.name, entry.platform, entry.address].some(value => value?.toLowerCase().includes(entryQuery))) : allEntries;

  function stage(event: React.MouseEvent<HTMLAnchorElement>, surface: 'creator-hub' | 'social', url: string) {
    // A prefilled draft is deliberately same-tab. Opening the link another way just opens the workspace.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!saveCreatorSourceDraft(guildId, surface, url)) {
      event.preventDefault();
      setError('Could not prefill the draft. You can still open the workspace and paste the profile URL.');
    }
  }

  return <section className="space-y-5" aria-labelledby="creator-sources-title">
    <header className="space-y-1">
      <h1 id="creator-sources-title" className="text-2xl font-semibold tracking-tight">Creator Sources</h1>
      <p className="text-sm text-muted-foreground">Reuse a configured profile. Creator Hub updates one message; Social Alerts sends new notifications.</p>
    </header>
    {!data ? <p role="status" className="text-sm text-muted-foreground">Loading configured sources.</p> : null}
    {data && (!data.hub || !data.social) ? <div className="flex flex-wrap items-center gap-3">
      <p role="status" className="text-sm text-muted-foreground">{!data.hub && !data.social ? 'Could not load configured sources.' : (data.hub ? 'Social Alerts' : 'Creator Hub') + ' could not be loaded. Showing sources that are available.'}</p>
      <Button size="sm" variant="outline" onClick={() => { setData(null); setLoadAttempt(n => n + 1); }}>Retry</Button>
    </div> : null}
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    {allEntries.length > 0 ? <Input className="max-w-sm" type="search" aria-label="Search creator sources" placeholder="Search by name, platform, or URL" value={search} onChange={event => setSearch(event.target.value)} /> : null}
    {!entries.length && allEntries.length ? <p className="text-sm text-muted-foreground">No sources match this search.</p> : null}
    {!allEntries.length && data?.hub && data.social ? <div className="space-y-3 rounded-lg border bg-card p-4">
      <p className="text-sm text-muted-foreground">No sources yet. Add a profile in Creator Hub or create an alert to see it here.</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline"><a href={hubPath}>Open Creator Hub</a></Button>
        <Button asChild variant="outline"><a href={socialPath}>Open Social Alerts</a></Button>
      </div>
    </div> : null}
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {entries.map(entry => {
        const profile = entry.profileUrl;
        const provider = profile && alertProviderForProfile(profile);
        const ready = !!provider && data?.social?.capabilities.some(cap => cap.provider === provider && cap.ready);
        return <article key={entry.key} aria-label={entry.platform + ': ' + entry.name} className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
          <header className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{entry.platform}</p>
            <h2 className="font-semibold break-words">{entry.name}</h2>
            {entry.address && <p className="break-all text-xs text-muted-foreground">{entry.address}</p>}
          </header>
          <div className="flex flex-wrap items-center gap-2">
            {entry.hubMode ? <Button variant="outline" size="sm" asChild><a href={hubPath}>Open Hub ({entry.hubMode})</a></Button>
              : profile && data?.hub ? <Button variant="outline" size="sm" asChild><a href={hubPath} onClick={event => stage(event, 'creator-hub', profile)}>Prepare Hub profile</a></Button> : null}
            {!entry.alerts.length && profile && ready ? <Button variant="outline" size="sm" asChild><a href={socialPath} onClick={event => stage(event, 'social', profile)}>Prepare alert</a></Button> : null}
          </div>
          {entry.alerts.length > 0 ? <ul className="space-y-2 border-t pt-2" aria-label="Existing alerts">
            {entry.alerts.map(alert => <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <a className="min-w-0 break-words font-medium underline underline-offset-2" href={buildDashboardPath({ guildId, tab: 'social', ruleId: alert.id })}>{alert.name}{alert.channelName ? ' · #' + alert.channelName : ''}</a>
              <StatusBadge tone={alert.enabled ? 'success' : 'warning'} label={alert.enabled ? 'Enabled' : 'Paused'} />
            </li>)}
          </ul> : null}
          {!entry.alerts.length && provider && data?.social && !ready ? <p className="text-xs text-muted-foreground">{entry.platform} alert setup is not ready.</p> : null}
        </article>;
      })}
    </div>
  </section>;
}
