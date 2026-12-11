import { useId } from 'react';
import type { NetworkWorkspace } from '../../shared/network-console';
import { buildNetworkTopology, type TopologyServer } from '../lib/network-topology';
import { Badge } from './ui/badge';
import { Button } from './ui/button';

const statusText = {
  active: 'Connected',
  listed: 'Directory only',
  pending: 'Pending',
  paused: 'Paused',
};

export function NetworkTopologyView({ guildId, workspace, managedGuilds, onOpenServer, onManageConnection }: {
  guildId: string;
  workspace: NetworkWorkspace;
  managedGuilds: readonly TopologyServer[];
  onOpenServer?: (guildId: string) => void;
  onManageConnection?: (guildId: string) => void;
}) {
  const title = useId();
  const groups = buildNetworkTopology(guildId, workspace, managedGuilds);
  return (
    <section className="space-y-3" aria-labelledby={title}>
      <h2 id={title} className="font-semibold">Network servers</h2>
      {!groups.length ? <p className="text-sm text-muted-foreground">Create or connect a network to see its servers here.</p>
        : <ul className="space-y-3">
          {groups.map(group => <li key={group.id} className="min-w-0 space-y-3 rounded-xl border p-4">
            <header className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="min-w-0 break-words font-medium">{group.name}</h3>
              <p className="text-xs text-muted-foreground">{group.peers.filter(peer => peer.state === 'active').length} connected</p>
            </header>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2">
              <p className="min-w-0 break-words text-sm font-medium">{group.root.label}</p>
              <Badge variant="outline">{group.root.current ? 'Primary server · this server' : 'Primary server'}</Badge>
              {group.root.canOpen && onOpenServer && <Button type="button" variant="outline" size="sm"
                aria-label={`Open ${group.root.label}`} onClick={() => onOpenServer(group.id)}>Open server</Button>}
            </div>
            {group.peers.length ? <ul aria-label="Network servers" className="space-y-2">
              {group.peers.map(peer => <li key={peer.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                <span className="min-w-0 break-words text-sm">{peer.label}{peer.id === guildId && <span className="text-muted-foreground"> · This server</span>}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={peer.state === 'active' ? 'secondary' : 'outline'}>{statusText[peer.state]}</Badge>
                  {peer.canOpen && onOpenServer && <Button type="button" variant="outline" size="sm"
                    aria-label={`Open ${peer.label}`} onClick={() => onOpenServer(peer.id)}>Open server</Button>}
                  {group.root.current && peer.state !== 'listed' && onManageConnection && <Button type="button" variant="ghost" size="sm"
                    aria-label={`Manage connection to ${peer.label}`} onClick={() => onManageConnection(peer.id)}>Manage connection</Button>}
                </div>
              </li>)}
            </ul> : <p className="text-sm text-muted-foreground">No other servers are visible in this network.</p>}
          </li>)}
        </ul>}
    </section>
  );
}
