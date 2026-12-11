import type { NetworkPeerState, NetworkWorkspace } from '../../shared/network-console';
import type { GuildSummary } from '../../shared/types';

export type TopologyServer = Pick<GuildSummary, 'id' | 'name' | 'authorityReason' | 'installationStatus'>;

type TopologyPeer = {
  id: string;
  label: string;
  state: NetworkPeerState | 'listed';
  canOpen: boolean;
};

type TopologyGroup = {
  id: string;
  name: string;
  root: { label: string; current: boolean; canOpen: boolean };
  peers: TopologyPeer[];
};

const statusOrder = { active: 0, listed: 1, pending: 2, paused: 3 } as const;
const manageable = new Set<TopologyServer['authorityReason']>(['owner', 'administrator', 'manage_guild']);

export function buildNetworkTopology(guildId: string, workspace: NetworkWorkspace, managedGuilds: readonly TopologyServer[]): TopologyGroup[] {
  const known = new Map(managedGuilds.filter(guild => manageable.has(guild.authorityReason)).map(guild => [guild.id, guild]));
  const canOpen = (id: string) => known.get(id)?.installationStatus === 'installed';
  const groups = new Map<string, TopologyGroup>();
  const groupFor = (id: string, name: string) => {
    const existing = groups.get(id);
    if (existing) return existing;
    const current = id === guildId;
    const group: TopologyGroup = {
      id, name, peers: [],
      root: { label: known.get(id)?.name ?? (current ? 'This server' : 'Network host'), current, canOpen: !current && canOpen(id) },
    };
    groups.set(id, group);
    return group;
  };
  if (workspace.ownedName) groupFor(guildId, workspace.ownedName);
  for (const link of workspace.links) {
    if (link.ownerGuildId !== guildId && link.peerGuildId !== guildId) continue;
    const group = groupFor(link.ownerGuildId, link.networkName);
    const id = link.peerGuildId;
    group.peers.push({
      id, canOpen: id !== guildId && canOpen(id), state: link.state,
      label: known.get(id)?.name ?? (id === guildId ? 'This server' : 'Server ' + id),
    });
  }
  for (const directory of workspace.directories) {
    const group = groups.get(directory.ownerGuildId);
    // A directory is an opt-in listing, not proof of a direct relationship.
    // If a direct inbound link is paused or its consent withdrawn, ignore stale data.
    if (!group || (directory.ownerGuildId !== guildId && !workspace.links.some(link =>
      link.ownerGuildId === directory.ownerGuildId && link.peerGuildId === guildId &&
      link.state === 'active' && link.mutualDirectory))) continue;
    const seen = new Set(group.peers.map(peer => peer.id));
    for (const member of directory.members) {
      if (member.guildId === directory.ownerGuildId || member.guildId === guildId || seen.has(member.guildId)) continue;
      seen.add(member.guildId);
      group.peers.push({ id: member.guildId, canOpen: canOpen(member.guildId), state: 'listed', label: member.label });
    }
  }
  return [...groups.values()].sort((a, b) =>
    Number(b.root.current) - Number(a.root.current) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map(group => ({ ...group, peers: group.peers.sort((a, b) =>
      statusOrder[a.state] - statusOrder[b.state] || a.label.localeCompare(b.label) || a.id.localeCompare(b.id)) }));
}
