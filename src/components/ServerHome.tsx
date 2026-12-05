import { IconArrowRight, IconChevronDown, IconPlus, IconRefresh } from '@tabler/icons-react';
import type { MouseEvent } from 'react';
import type { GuildSummary } from '../../shared/types';
import { GuildAvatar } from '@/components/GuildAvatar';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { buildDashboardPath } from '@/lib/routing';

interface ServerHomeProps {
  guilds: GuildSummary[];
  isFixture: boolean;
  refreshing: boolean;
  lookupError?: string | null;
  onOpen: (guildId: string, tab: 'overview' | 'setup') => void;
  onInstall: (guild: GuildSummary | null) => void;
  onRefresh: () => void;
  onLookup: (serverId: string) => void;
}

function openOnClick(event: MouseEvent<HTMLAnchorElement>, action: () => void) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
  event.preventDefault();
  action();
}

export function ServerHome({ guilds, isFixture, refreshing, lookupError, onOpen, onInstall, onRefresh, onLookup }: ServerHomeProps) {
  const sorted = [...guilds].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const installed = sorted.filter((guild) => guild.installationStatus === 'installed');
  const discovery = sorted.filter((guild) => guild.installationStatus !== 'installed');
  const heading = installed.length ? 'Installed servers' : guilds.length ? 'No verified installations yet' : 'No manageable Discord servers found';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="select-none text-balance text-2xl font-semibold">Your servers</h1>
          <p className="text-pretty text-sm text-muted-foreground">Choose a server you manage where Intendant is installed.</p>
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
                ? 'Install Intendant or check a server in Find or set up a server below.'
                : 'Discord did not report any servers this account can manage. If a server is missing, find it by ID.'}
            </CardDescription>
          ) : null}
        </CardHeader>
        {installed.length ? (
          <CardContent>
            <ul className="grid gap-2 sm:grid-cols-2">
              {installed.map((guild) => (
                <li key={guild.id} className="min-w-0">
                  <Button asChild variant="outline" className="h-auto min-h-14 w-full min-w-0 justify-start whitespace-normal p-3 text-left">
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
                </li>
              ))}
            </ul>
          </CardContent>
        ) : null}
      </Card>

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
    </div>
  );
}
