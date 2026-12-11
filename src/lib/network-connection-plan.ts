import type { NetworkWorkspace } from '../../shared/network-console';
import type { GuildSummary } from '../../shared/types';

export type NetworkPlanServer = Pick<GuildSummary, 'id' | 'name' | 'authorityReason' | 'installationStatus'>;
export const connectionPlanLimit = 8;
const validId = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);

export function hasNetworkAdministrator(reason: NetworkPlanServer['authorityReason'] | undefined) {
  return reason === 'owner' || reason === 'administrator';
}

export function canPlanServer(server: NetworkPlanServer) {
  return ['owner', 'administrator', 'manage_guild'].includes(server.authorityReason);
}

export function connectionPlanKey(accountId: string | undefined, guildId: string, fixture: boolean) {
  return validId(accountId) && validId(guildId) ? `intendant:network-plan:v1:${fixture ? 'fixture' : 'live'}:${accountId}:${guildId}` : null;
}

export function readConnectionPlan(key: string | null): string[] {
  if (!key) return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 512) return [];
    const values: unknown = JSON.parse(raw);
    return Array.isArray(values) ? [...new Set(values.filter(validId))].slice(0, connectionPlanLimit) : [];
  } catch { return []; }
}

export function writeConnectionPlan(key: string | null, ids: string[]) {
  if (!key || ids.length > connectionPlanLimit || !ids.every(validId)) return false;
  try {
    if (ids.length) localStorage.setItem(key, JSON.stringify(ids));
    else localStorage.removeItem(key);
    return true;
  } catch { return false; }
}

type Next = 'review' | 'connections' | null;

export function describeConnectionPlanRow(source: NetworkPlanServer | undefined, peer: NetworkPlanServer | undefined, workspace: NetworkWorkspace) {
  const state = (label: string, detail: string, next: Next = null) => ({ label, detail, next });
  if (!source || !hasNetworkAdministrator(source.authorityReason) || !peer || !canPlanServer(peer) || (source.authorityReason !== 'owner' && !hasNetworkAdministrator(peer.authorityReason)) || source.id === peer.id) {
    return state('Access unavailable', 'You no longer have verified access to this server.');
  }
  const links = workspace.links.filter(link => (link.ownerGuildId === source.id && link.peerGuildId === peer.id)
    || (link.ownerGuildId === peer.id && link.peerGuildId === source.id));
  // A pair can have links in both directions. Any existing link keeps it out of the new-connection flow.
  if (links.some(link => link.state === 'active')) return state('Connected', 'Review sharing or role sync separately.', 'connections');
  if (links.some(link => link.state === 'pending')) return state('Request pending', 'Review the current request in Connections.', 'connections');
  if (links.length) return state('Paused', 'Review the existing connection before reconnecting.', 'connections');
  if (!workspace.ownedName) return state('Needs a network', 'Create a network on this server first.');
  if (source.installationStatus === 'not_installed' || peer.installationStatus === 'not_installed') {
    return state('Install Intendant', `Check Setup on ${source.installationStatus === 'not_installed' ? source.name : peer.name}.`);
  }
  if (source.installationStatus !== 'installed' || peer.installationStatus !== 'installed') {
    return state('Installation unverified', 'Verify the installation in Setup before connecting.');
  }
  return hasNetworkAdministrator(peer.authorityReason)
    ? state('Check both installations', 'You can connect directly after checking Administrator access on both servers.', 'review')
    : state('Owner approval required', 'Check both installations before requesting approval.', 'review');
}
