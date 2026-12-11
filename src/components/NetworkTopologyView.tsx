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

export function NetworkTopologyView({ guildId, workspace, managedGuilds, onOpenServer }: {
  guildId: string;
  workspace: NetworkWorkspace;
  managedGuilds: readonly TopologyServer[];
  onOpenServer?: (guildId: string) => void;
}) {
  const title = useId();
  const groups = buildNetworkTopology(guildId, workspace, managedGuilds);
  return (
    <section className="space-y-3" aria-labelledby={title}>
      <h2 id={title} className="font-semibold">Network map</h2>
      {!groups.length ? <p className="text-sm text-muted-foreground">Create or connect a network to see its servers here.</p>
        : <ul className="grid gap-3 lg:grid-cols-2">
          {groups.map(group => <li key={group.id} className="min-w-0 space-y-3 rounded-xl border p-4">
            <h3 className="break-words font-medium">{group.name}</h3>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2">
              <p className="min-w-0 break-words text-sm font-medium">{group.root.label}</p>
              <Badge variant="outline">{group.root.current ? 'Host · this server' : 'Host'}</Badge>
              {group.root.canOpen && onOpenServer && <Button type="button" variant="outline" size="sm"
                aria-label={`Open ${group.root.label}`} onClick={() => onOpenServer(group.id)}>Open server</Button>}
            </div>
            {group.peers.length ? <ul aria-label="Network servers" className="ml-2 space-y-2 border-l pl-3">
              {group.peers.map(peer => <li key={peer.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                <span className="min-w-0 break-words text-sm">{peer.label}{peer.id === guildId && <span className="text-muted-foreground"> · This server</span>}</span>
                <Badge variant={peer.state === 'active' ? 'secondary' : 'outline'}>{statusText[peer.state]}</Badge>
                {peer.canOpen && onOpenServer && <Button type="button" variant="outline" size="sm"
                  aria-label={`Open ${peer.label}`} onClick={() => onOpenServer(peer.id)}>Open server</Button>}
              </li>)}
            </ul> : <p className="text-sm text-muted-foreground">No other servers are visible in this network.</p>}
          </li>)}
        </ul>}
    </section>
  );
}
