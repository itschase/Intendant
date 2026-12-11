import { IconArrowRight, IconChevronDown, IconPlus, IconRefresh, IconStar, IconStarFilled } from '@tabler/icons-react';
import { useEffect, useState, type MouseEvent } from 'react';
import type { NetworkPortfolio } from '../../shared/network-console';
import type { GuildSummary } from '../../shared/types';
import { GuildAvatar } from '@/components/GuildAvatar';
import { StatusBadge } from '@/components/StatusBadge';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { buildDashboardPath } from '@/lib/routing';
import { favoriteServerKey, readFavoriteServers, toggleFavoriteServer } from '@/lib/favorite-servers';

interface ServerHomeProps {
  guilds: GuildSummary[];
  isFixture: boolean;
  accountId?: string;
  refreshing: boolean;
  lookupError?: string | null;
  onOpen: (guildId: string, tab: 'overview' | 'setup' | 'networks') => void;
  onInstall: (guild: GuildSummary | null) => void;
  onRefresh: () => void;
  onLookup: (serverId: string) => void;
  onSignOutEverywhere?: () => Promise<void>;
}

function openOnClick(event: MouseEvent<HTMLAnchorElement>, action: () => void) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
  event.preventDefault();
  action();
}

export function ServerHome(props: ServerHomeProps) {
  const storageKey = favoriteServerKey(props.accountId, props.isFixture);
  return <ScopedServerHome key={storageKey ?? 'no-account'} {...props} storageKey={storageKey} />;
}

function NetworkPortfolioCard({ onOpen }: Pick<ServerHomeProps, 'onOpen'>) {
  const [request, setRequest] = useState(0);
  const [portfolio, setPortfolio] = useState<NetworkPortfolio | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = new AbortController();
    async function fetchPortfolio() {
      try {
        const response = await fetch('/api/guilds?view=network-portfolio', { signal: load.signal, cache: 'no-store' });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data?.networks)) throw new Error(data?.error || 'Could not load your networks.');
        if (!load.signal.aborted) setPortfolio(data);
      } catch (cause) {
        if (!load.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load your networks.');
      }
    }
    void fetchPortfolio();
    return () => load.abort();
  }, [request]);
  const loading = !portfolio && !error;
  return <Card aria-busy={loading}>
    <CardHeader className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="select-none text-lg font-medium">Your networks</h2>
      <Button size="sm" variant="outline" disabled={loading} onClick={() => {
        setPortfolio(null);
        setError('');
        setRequest(previous => previous + 1);
      }}>{loading ? 'Loading networks' : error ? 'Retry networks' : 'Refresh networks'}</Button>
    </CardHeader>
    <CardContent>
      {loading && <>
        <p role="status" className="sr-only">Loading your networks.</p>
        <Skeleton className="h-14 w-full" />
      </>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {portfolio && (portfolio.networks.length ? <ul className="grid gap-2 sm:grid-cols-2">
        {portfolio.networks.map(network => <li key={network.guildId} className="min-w-0">
          <Button asChild variant="outline" className="h-auto w-full justify-between whitespace-normal p-3 text-left">
            <a href={buildDashboardPath({ guildId: network.guildId, tab: 'networks' })}
              onClick={event => openOnClick(event, () => onOpen(network.guildId, 'networks'))}>
              <span className="min-w-0 space-y-1">
                <span className="block break-words">{network.name}</span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {network.connected} connected · {network.pending} pending · {network.paused} paused
                </span>
              </span>
              <IconArrowRight aria-hidden="true" />
            </a>
          </Button>
        </li>)}
      </ul> : <p role="status" className="text-sm text-muted-foreground">No networks found for the servers you administer.</p>)}
      {portfolio?.limited && <p className="mt-2 text-sm text-muted-foreground">Showing the first 100 networks by name.</p>}
    </CardContent>
  </Card>;
}

function AccountSessions({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function signOut() {
    setPending(true);
    setError('');
    try {
      await onSignOut();
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign out of all sessions.');
    } finally {
      setPending(false);
    }
  }
  return <AlertDialog open={open} onOpenChange={next => {
    if (pending) return;
    setError('');
    setOpen(next);
  }}>
    <AlertDialogTrigger asChild><Button size="sm" variant="outline">Sign out everywhere</Button></AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Sign out everywhere?</AlertDialogTitle>
        <AlertDialogDescription>This ends every Intendant session for your account, including this browser.</AlertDialogDescription>
      </AlertDialogHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
        <Button type="button" disabled={pending} onClick={() => void signOut()}>{pending ? 'Signing out…' : 'Sign out everywhere'}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

function ScopedServerHome({ guilds, isFixture, accountId, refreshing, lookupError, onOpen, onInstall, onRefresh, onLookup, onSignOutEverywhere, storageKey }: ServerHomeProps & { storageKey: string | null }) {
  const [favorites, setFavorites] = useState(() => readFavoriteServers(storageKey));
  const [favoriteNotice, setFavoriteNotice] = useState('');
  function toggleFavorite(id: string) {
    if (!storageKey) return;
    const next = toggleFavoriteServer(storageKey, id);
    if (next === 'full') setFavoriteNotice('Remove a favorite to add another.');
    else if (!next) setFavoriteNotice('Could not save favorites in this browser.');
    else {
      setFavorites(next);
      setFavoriteNotice('');
    }
  }
  const sorted = [...guilds].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const installed = sorted.filter(guild => guild.installationStatus === 'installed')
    .sort((left, right) => Number(favorites.includes(right.id)) - Number(favorites.includes(left.id)));
  const networkServers = installed.filter(guild => guild.authorityReason === 'owner' || guild.authorityReason === 'administrator');
  const discovery = sorted.filter((guild) => guild.installationStatus !== 'installed');
  const heading = installed.length ? 'Installed servers' : guilds.length ? 'No verified installations yet' : 'No manageable Discord servers found';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="select-none text-balance text-2xl font-semibold">Your servers</h1>
          <p className="text-pretty text-sm text-muted-foreground">Open a server to manage it.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isFixture ? (
            <Button variant="outline" onClick={onRefresh} disabled={refreshing}>
              <IconRefresh aria-hidden="true" />
              {refreshing ? 'Refreshing servers' : 'Refresh servers'}
            </Button>
          ) : null}
          <Button onClick={() => onInstall(null)}><IconPlus aria-hidden="true" />Add to Discord</Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <h2 className="select-none text-lg font-medium">{heading}</h2>
          {!installed.length ? (
            <CardDescription>
              {guilds.length
                ? 'Choose a server below to install or verify Intendant.'
                : 'Discord did not report any servers this account can manage. If a server is missing, find it by ID.'}
            </CardDescription>
          ) : null}
        </CardHeader>
        {installed.length ? (
          <CardContent>
            {favoriteNotice && <p role="status" className="mb-2 text-sm text-muted-foreground">{favoriteNotice}</p>}
            <ul className="grid gap-2 sm:grid-cols-2">
              {installed.map((guild) => (
                <li key={guild.id} className="flex min-w-0 items-center gap-1 rounded-lg">
                  <Button asChild variant="outline" className="h-auto min-h-14 min-w-0 flex-1 justify-start whitespace-normal p-3 text-left">
                    <a
                      href={buildDashboardPath({ guildId: guild.id, tab: 'overview' })}
                      onClick={(event) => openOnClick(event, () => onOpen(guild.id, 'overview'))}
                    >
                      <GuildAvatar name={guild.name} guildId={guild.id} iconHash={guild.iconHash} />
                      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                        <span className="min-w-0 break-words">{guild.name}</span>
                        {guild.diagnosticStatus === 'missing_permissions' ? (
                          <StatusBadge tone="warning" label="Needs setup" />
                        ) : null}
                      </span>
                      <IconArrowRight aria-hidden="true" />
                    </a>
                  </Button>
                  {storageKey && <Button type="button" variant="ghost" size="icon"
                    aria-label={guild.name + ' favorite'} aria-pressed={favorites.includes(guild.id)}
                    title={favorites.includes(guild.id) ? 'Remove favorite' : 'Add favorite'}
                    onClick={() => toggleFavorite(guild.id)}>
                    {favorites.includes(guild.id) ? <IconStarFilled aria-hidden="true" /> : <IconStar aria-hidden="true" />}
                  </Button>}
                </li>
              ))}
            </ul>
          </CardContent>
        ) : null}
      </Card>

      {!isFixture && accountId && !refreshing && networkServers.length > 0 &&
        <NetworkPortfolioCard key={networkServers.map(guild => `${guild.id}:${guild.authorityReason}`).sort().join(',')} onOpen={onOpen} />}

      {(discovery.length || !isFixture) ? (
        <details open={installed.length === 0 || Boolean(lookupError)} className="group rounded-lg border border-border bg-card">
          <summary className="flex cursor-pointer select-none list-none items-center justify-between gap-2 rounded-lg px-4 py-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/30 [&::-webkit-details-marker]:hidden">
            Find or set up a server
            <IconChevronDown size={16} className="shrink-0 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="space-y-4 border-t border-border p-4">
            {discovery.length ? (
              <ul className="divide-y divide-border">
                {discovery.map((guild) => (
                  <li key={guild.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <GuildAvatar name={guild.name} guildId={guild.id} iconHash={guild.iconHash} size="sm" />
                      <span className="min-w-0 break-words text-sm font-medium">{guild.name}</span>
                    </div>
                    {guild.installationStatus === 'not_installed' ? (
                      <Button size="sm" variant="outline" onClick={() => onInstall(guild)}>Invite bot</Button>
                    ) : (
                      <Button size="sm" variant="outline" asChild>
                        <a href={buildDashboardPath({ guildId: guild.id, tab: 'setup' })}
                          onClick={(event) => openOnClick(event, () => onOpen(guild.id, 'setup'))}>Verify installation</a>
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            {!isFixture ? (
              <form className="max-w-md space-y-2" onSubmit={(event) => {
                event.preventDefault();
                const id = new FormData(event.currentTarget).get('serverId');
                if (typeof id === 'string' && /^\d{17,20}$/.test(id.trim())) onLookup(id.trim());
              }}>
                <Label htmlFor="server-home-lookup">Discord server ID</Label>
                <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                  <Input className="min-w-0 flex-1" id="server-home-lookup" name="serverId" inputMode="numeric" pattern="[0-9]{17,20}" aria-describedby="server-home-lookup-help" required />
                  <Button variant="outline" type="submit" disabled={refreshing}>Find server</Button>
                </div>
                <p id="server-home-lookup-help" className="text-sm text-muted-foreground">In Discord Developer Mode, right-click the server and choose Copy Server ID.</p>
                {lookupError ? <p role="alert" className="text-sm text-destructive">{lookupError}</p> : null}
              </form>
            ) : null}
          </div>
        </details>
      ) : null}
      {!isFixture && onSignOutEverywhere && <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
        <h2 className="select-none text-sm font-medium">Account sessions</h2>
        <AccountSessions onSignOut={onSignOutEverywhere} />
      </section>}
    </div>
  );
}
