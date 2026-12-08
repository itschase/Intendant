import type { GuildRolesResponse, GuildSummary, UserAuthorityReason } from '../../shared/types';
import { snapshotRoleDrift, type RoleDriftSnapshot } from '@/lib/server-role-drift';
import { AdapterError } from '@/lib/data-adapter';

export const FLEET_CHECK_LIMIT = 4;
const authorityLabels = {
  owner: 'Owner',
  administrator: 'Administrator',
  manage_guild: 'Manage Server',
} as const;
export type FleetAuthority = keyof typeof authorityLabels;

export function fleetAuthority(reason: UserAuthorityReason): FleetAuthority | null {
  return Object.hasOwn(authorityLabels, reason) ? reason as FleetAuthority : null;
}

export function managedFleetServers(guilds: readonly GuildSummary[]) {
  const unique = new Map(guilds.filter(guild => fleetAuthority(guild.authorityReason)).map(guild => [guild.id, guild]));
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

type Gap = 'canSend' | 'canEmbed' | 'canAttach' | 'canManageWebhooks';
export const gapLabels: Record<Gap, string> = {
  canSend: 'Cannot post',
  canEmbed: 'Cannot embed',
  canAttach: 'Cannot attach',
  canManageWebhooks: 'Cannot manage webhooks',
};

type Verified = {
  state: 'verified';
  authority: string;
  installation: GuildRolesResponse['installationStatus'];
  checkedAt: string;
  roleSnapshot?: RoleDriftSnapshot | null;
  manageRoles: boolean | null;
  administrator: boolean | null;
  roles: { manageable: number; hierarchy: number; managed: number; missingPermission: number; unknown: number } | null;
  channels: { checked: number; gaps: Record<Gap, number> } | null;
};
export type FleetObservation = Verified | { state: 'checking' | 'denied' | 'unavailable' | 'limited' | 'skipped' };

function limited(seconds?: number | null) {
  return Math.ceil(Number.isFinite(seconds) && seconds && seconds > 0 ? seconds : 30);
}

export function fleetReadFailure(error: unknown): { observation: FleetObservation; retryDelay?: number; sessionLost?: boolean } {
  if (error instanceof AdapterError) {
    const authorityThrottled = error.status === 503 && error.code === 'DISCORD_AUTHORITY_UNAVAILABLE' &&
      /\brate.limit(?:ed|ing)?\b|\b429\b/i.test(error.message);
    if (error.status === 429 || authorityThrottled) {
      const delay = /\bin about (\d+(?:\.\d+)?) seconds?\b/i.exec(error.message)?.[1];
      return { observation: { state: 'limited' }, retryDelay: limited(delay ? Number(delay) : null) };
    }
    if (error.status === 401 || error.code === 'DISCORD_SESSION_REVOKED') return { observation: { state: 'denied' }, sessionLost: true };
    if (error.status === 403) return { observation: { state: 'denied' } };
  }
  return { observation: { state: 'unavailable' } };
}

export function inspectFleetResult(value: GuildRolesResponse, guildId: string): { observation: FleetObservation; retryDelay?: number } {
  const authority = fleetAuthority(value.userAuthority.reason);
  if (value.guild.id !== guildId || !value.userAuthority.authorized || !authority) {
    return { observation: { state: 'denied' } };
  }
  if (value.rateLimited) return { observation: { state: 'limited' }, retryDelay: limited(value.retryAfterSeconds) };
  const roleList = value.installationStatus === 'installed' && value.roles.length ? value.roles : null;
  const roles = roleList ? {
    manageable: roleList.filter(role => role.manageability === 'manageable').length,
    hierarchy: roleList.filter(role => role.manageability === 'blocked_hierarchy' || role.manageability === 'blocked_bot_highest').length,
    managed: roleList.filter(role => role.manageability === 'blocked_managed').length,
    missingPermission: roleList.filter(role => role.manageability === 'blocked_missing_permission').length,
    unknown: roleList.filter(role => role.manageability === 'unknown').length,
  } : null;
  const channels = value.installationStatus === 'installed' && value.channelCoverage.status === 'partial_verified' && Array.isArray(value.deliveryChannels)
    ? { checked: value.deliveryChannels.length, gaps: {
      canSend: value.deliveryChannels.filter(channel => !channel.canSend).length,
      canEmbed: value.deliveryChannels.filter(channel => !channel.canEmbed).length,
      canAttach: value.deliveryChannels.filter(channel => !channel.canAttach).length,
      canManageWebhooks: value.deliveryChannels.filter(channel => !channel.canManageWebhooks).length,
    } } : null;

  const observation: Verified = {
    state: 'verified', authority: authorityLabels[authority], checkedAt: value.checkedAt,
    installation: value.installationStatus, roles, channels, roleSnapshot: snapshotRoleDrift(value),
    manageRoles: value.installationStatus === 'installed' ? value.botRoleContext.botHasManageRoles : null,
    administrator: value.installationStatus === 'installed' ? value.botRoleContext.botHasAdministrator : null,
  };
  // The existing API flags main inspection throttles in rateLimited. A channel-only
  // throttle currently appears as unavailable channel coverage plus a diagnostic.
  // Pause later servers and do not claim channel access for this one.
  const partialThrottle = value.channelCoverage.status !== 'partial_verified' &&
    /\brate.limit(?:ed|ing)?\b|\b429\b/i.test(value.channelCoverage.summary);
  return { observation, ...(partialThrottle ? { retryDelay: limited(value.retryAfterSeconds) } : {}) };
}

export function fleetNeedsAttention(observation: FleetObservation | undefined): boolean {
  if (observation?.state !== 'verified') return true;
  return observation.installation !== 'installed' || observation.manageRoles !== true || observation.administrator !== true ||
    !observation.roles || !!(observation.roles.hierarchy || observation.roles.missingPermission || observation.roles.unknown) ||
    !observation.channels || !observation.channels.checked || Object.values(observation.channels.gaps).some(count => count > 0);
}

export function remainingFleetSeconds(deadline: number) {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

export function fleetRetryDeadline(seconds: number) {
  return Date.now() + seconds * 1000;
}
