import { hasNeutralAutoRolePermissions } from '../../shared/auto-role-permissions';
import type { DiscordChannel, DiscordGuild, DiscordMember, DiscordRole } from '../types';
import { FULL_DISCORD_PERMISSIONS as permissions, isRoleStrictlyLowerThan } from './roles';

type Denial = 'unconfigured_role' | 'unverified_state' | 'managed_role' | 'protected_role' | 'protected_member' |
  'bot_permission' | 'hierarchy' | 'guild_privilege' | 'channel_privilege' | 'unowned_assignment';

export type CommunityRoleDecision = { ok: true; changeRequired: boolean } | { ok: false; reason: Denial };

export function evaluateCommunityRoleChange(options: {
  guild: DiscordGuild;
  channels: readonly DiscordChannel[] | null;
  bot: DiscordMember | null;
  member: DiscordMember | null;
  roleId: string;
  configuredRoleIds: ReadonlySet<string>;
  protectedRoleIds: ReadonlySet<string>;
  ownedRoleIds: ReadonlySet<string>;
  operation: 'add' | 'remove';
  // Only use for signed, owner-initiated selections of neutral color roles.
  allowOwnerSelfSelection?: boolean;
}): CommunityRoleDecision {
  const { guild, channels, bot, member, roleId, configuredRoleIds, protectedRoleIds, ownedRoleIds, operation } = options;
  if (!configuredRoleIds.has(roleId)) return { ok: false, reason: 'unconfigured_role' };
  if (protectedRoleIds.has(roleId)) return { ok: false, reason: 'protected_role' };
  const ownerSelfSelection = options.allowOwnerSelfSelection === true && member?.user?.id === guild.owner_id;
  if (!channels || !bot?.user || !member?.user || bot.user.id === member.user.id || (member.user.id === guild.owner_id && !ownerSelfSelection)) {
    return { ok: false, reason: channels && bot?.user && member?.user ? 'protected_member' : 'unverified_state' };
  }
  const roles = new Map(guild.roles.map((role) => [role.id, role]));
  const candidate = roles.get(roleId);
  const everyone = roles.get(guild.id);
  if (!candidate || !everyone || roles.size !== guild.roles.length ||
      guild.roles.some((role) => !/^\d+$/.test(role.permissions) || !/^\d+$/.test(role.id) || !Number.isSafeInteger(role.position)) ||
      [...bot.roles, ...member.roles].some((id) => !roles.has(id))) return { ok: false, reason: 'unverified_state' };
  if (candidate.id === guild.id || candidate.managed || Object.keys(candidate.tags ?? {}).length) {
    return { ok: false, reason: 'managed_role' };
  }

  const publicBits = BigInt(everyone.permissions);
  const botBits = bot.roles.reduce((bits, id) => bits | BigInt(roles.get(id)!.permissions), publicBits);
  if ((botBits & (permissions.ADMINISTRATOR | permissions.MANAGE_ROLES)) === 0n) return { ok: false, reason: 'bot_permission' };
  const ceiling = bot.roles.reduce<DiscordRole>((highest, id) => {
    const role = roles.get(id)!;
    return isRoleStrictlyLowerThan(highest, role) ? role : highest;
  }, everyone);
  if (!isRoleStrictlyLowerThan(candidate, ceiling) || (!ownerSelfSelection && member.roles.some((id) => !isRoleStrictlyLowerThan(roles.get(id)!, ceiling)))) {
    return { ok: false, reason: 'hierarchy' };
  }

  if (!hasNeutralAutoRolePermissions(candidate.permissions, everyone.permissions)) return { ok: false, reason: 'guild_privilege' };
  for (const channel of channels) {
    if (!channel.permission_overwrites) return { ok: false, reason: 'unverified_state' };
    const relevant = channel.permission_overwrites.filter((entry) => entry.type === 0 && (entry.id === candidate.id || entry.id === guild.id));
    if (relevant.some((entry) => !/^\d+$/.test(entry.allow) || !/^\d+$/.test(entry.deny))) return { ok: false, reason: 'unverified_state' };
    // Candidate role allows take precedence over denies on another role or @everyone.
    // Keep automated roles neutral with respect to the channel overwrite layer.
    if (relevant.some((entry) => entry.id === candidate.id && (BigInt(entry.allow) !== 0n || BigInt(entry.deny) !== 0n))) {
      return { ok: false, reason: 'channel_privilege' };
    }
  }

  const hasRole = member.roles.includes(roleId);
  if (operation === 'remove' && hasRole && !ownedRoleIds.has(roleId)) return { ok: false, reason: 'unowned_assignment' };
  return { ok: true, changeRequired: operation === 'add' ? !hasRole : hasRole };
}
