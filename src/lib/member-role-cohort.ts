import type { GuildMemberSummary, GuildRoleItem, GuildRolesResponse } from '../../shared/types';

export const MAX_COHORT_MEMBERS = 30;

// Only familiar participation grants are in scope. Unrecognized bits fail closed,
// even if the inventory's display-label list does not know about them yet.
const participationBits = [6n, 10n, 11n, 14n, 15n, 16n, 18n, 20n, 21n, 25n, 31n, 36n, 38n];
const participationMask = participationBits.reduce((mask, bit) => mask | (1n << bit), 0n);

const participationOverwriteLabels = new Set([
  'Add Reactions', 'View Channel', 'Send Messages', 'Embed Links', 'Attach Files',
  'Read Message History', 'Use External Emojis', 'Connect', 'Speak', 'Use Voice Activity',
  'Use Application Commands', 'Use External Stickers', 'Send Messages in Threads',
]);

export function isCohortMember(member: GuildMemberSummary) {
  return !member.isBot && !member.pending;
}

export function selectCohortMembers(
  roster: readonly GuildMemberSummary[], ids: readonly string[],
): GuildMemberSummary[] {
  const byId = new Map(roster.filter(isCohortMember).map(member => [member.userId, member]));
  return [...new Set(ids)].slice(0, MAX_COHORT_MEMBERS).flatMap(id => {
    const member = byId.get(id);
    return member ? [member] : [];
  });
}

export function cohortRoles(response: GuildRolesResponse, guildId: string): GuildRoleItem[] | null {
  if (response.guild.id !== guildId || !response.userAuthority.authorized ||
      response.installationStatus !== 'installed' || response.rateLimited ||
      !response.lastSuccessfulCheckAt || response.lastSuccessfulCheckAt !== response.checkedAt) return null;
  return response.roles.filter(role => (
    role.id !== guildId && !role.isEveryone && !role.managed && !role.hasAdministrator &&
    !role.botHoldsRole && !role.isBotHighestRole &&
    role.manageability === 'manageable' && role.hierarchyRelation === 'below_bot' &&
    /^\d{1,20}$/.test(role.rawPermissions) && (BigInt(role.rawPermissions) & ~participationMask) === 0n &&
    !role.channelOverwrites.some(overwrite => overwrite.allowedLabels.some(label => !participationOverwriteLabels.has(label)))
  )).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function planCohortRole(members: readonly GuildMemberSummary[], roleId: string) {
  const assigned = members.filter(member => member.roleIds.includes(roleId));
  const missing = members.filter(member => !member.roleIds.includes(roleId));
  return { assigned, missing };
}

export function summarizeCohortRoles(members: readonly GuildMemberSummary[]) {
  const coverage = new Map<string, { id: string; name: string; count: number }>();
  for (const member of members) {
    const names = new Map(member.roles.map(role => [role.id, role.name]));
    for (const id of new Set(member.roleIds)) {
      const role = coverage.get(id);
      if (role) role.count++;
      else coverage.set(id, { id, name: names.get(id) ?? 'Unknown role', count: 1 });
    }
  }
  return [...coverage.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
