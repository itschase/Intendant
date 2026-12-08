import { useState } from 'react';
import type { GuildRolesResponse, GuildSummary, NavTab } from '../../shared/types';
import type { IntendantAdapter } from '@/lib/data-adapter';
import type { RouteQueryState } from '@/lib/routing';
import { RoleDisplayBatch } from '@/components/RoleDisplayBatch';
import { DiscordRoleOrder } from '@/components/DiscordRoleOrder';
import { ServerFleetCompare } from '@/components/ServerFleetCompare';
import { roleOrderStorageKey } from '@/lib/role-order-presets';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

type View = NonNullable<RouteQueryState['ops']>;
type Props = {
  guild: GuildSummary;
  guilds: readonly GuildSummary[];
  inventory: GuildRolesResponse | null;
  loading: boolean;
  error: string | null;
  fixture: boolean;
  accountId?: string | null;
  csrfToken: string | null;
  adapter: Pick<IntendantAdapter, 'getGuildRoles'>;
  view: View;
  onViewChange: (view: View) => void;
  onRead: () => void;
  onOpenWorkspace: (guildId: string, tab: NavTab) => void;
};

export function ServerOperationsView({ guild, guilds, inventory, loading, error, fixture, accountId, csrfToken, adapter, view, onViewChange, onRead, onOpenWorkspace }: Props) {
  const [applying, setApplying] = useState(false);
  const snapshot = !loading && !error && inventory?.guild.id === guild.id ? inventory : null;
  const usable = snapshot && snapshot.userAuthority.authorized && snapshot.installationStatus === 'installed' && !snapshot.rateLimited ? snapshot : null;

  return <section className="mx-auto max-w-6xl space-y-5" aria-labelledby="server-ops-title">
    <header>
      <h1 id="server-ops-title" className="text-2xl font-semibold">Server Operations</h1>
      <p className="mt-1 text-sm text-muted-foreground">Review role changes in {guild.name} or check the servers you manage.</p>
    </header>
    <Tabs value={view} onValueChange={value => {
      if (!applying && (value === 'display' || value === 'order' || value === 'fleet')) onViewChange(value);
    }}>
      <TabsList aria-label="Server operations" className="max-w-full">
        <TabsTrigger value="display" disabled={applying} className="px-2 text-xs sm:text-sm">Bulk display edits</TabsTrigger>
        <TabsTrigger value="order" disabled={applying} className="px-2 text-xs sm:text-sm">Role order</TabsTrigger>
        <TabsTrigger value="fleet" disabled={applying} className="px-2 text-xs sm:text-sm">Compare servers</TabsTrigger>
      </TabsList>
      {view !== 'fleet' && <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
        <p className="text-sm text-muted-foreground" role="status">
          {loading ? 'Checking Discord roles.' : usable ? 'Current role inventory loaded.' : 'Load current roles to continue.'}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={onRead} disabled={loading || applying}>
          {loading ? 'Checking roles' : inventory ? 'Reload role inventory' : 'Load role inventory'}
        </Button>
      </div>}
      {view !== 'fleet' && (error || (snapshot && !usable)) &&
        <p role="alert" className="text-sm text-destructive">{error ?? snapshot?.statusMessage ?? 'Discord role access could not be verified.'}</p>}
      <TabsContent value="display" forceMount hidden={view !== 'display'}>
        {usable ? <RoleDisplayBatch inventory={usable} fixture={fixture} csrfToken={csrfToken} onRecheck={onRead} onApplyPending={setApplying} />
          : !loading && !error && <p className="p-3 text-sm text-muted-foreground">Choose specific roles after checking their current permissions.</p>}
      </TabsContent>
      <TabsContent value="order" forceMount hidden={view !== 'order'}>
        <DiscordRoleOrder presetKey={roleOrderStorageKey(accountId, guild.id, fixture)} inventory={usable} stale={Boolean(loading || error)} fixture={fixture} csrfToken={csrfToken}
          onRecheck={onRead} onBusyChange={setApplying} />
      </TabsContent>
      <TabsContent value="fleet" forceMount hidden={view !== 'fleet'}>
        <ServerFleetCompare guilds={guilds} adapter={adapter} onOpenWorkspace={onOpenWorkspace} />
      </TabsContent>
    </Tabs>
  </section>;
}
