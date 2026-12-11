export type NetworkPeerState = 'pending' | 'active' | 'paused';

export interface NetworkLink {
  ownerGuildId: string;
  peerGuildId: string;
  networkName: string;
  state: NetworkPeerState;
  ownDirectory: boolean;
  mutualDirectory: boolean;
}

export interface NetworkWorkspace {
  ownedName: string | null;
  links: NetworkLink[];
  directories: { ownerGuildId: string; members: { guildId: string; label: string }[] }[];
}

export interface NetworkPortfolio {
  networks: { guildId: string; name: string; connected: number; pending: number; paused: number }[];
  limited: boolean;
}

export type NetworkChange =
  | { action: 'save'; name: string }
  | { action: 'invite'; peerGuildId: string }
  | { action: 'connect'; peerGuildId: string }
  | { action: 'accept' | 'pause' | 'resume' | 'disconnect'; otherGuildId: string; direction: 'outbound' | 'inbound' }
  | { action: 'directory'; otherGuildId: string; direction: 'outbound' | 'inbound'; enabled: boolean };
