import type { GuildRoleItem, GuildRolesResponse } from '../../shared/types';

export type PlannedRole = { role: GuildRoleItem; anchor: string | null };

const snowflake = /^\d{17,20}$/;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compareHighestFirst(a: GuildRoleItem, b: GuildRoleItem): number {
  if (a.position !== b.position) return b.position - a.position;
  // Discord uses the smaller snowflake first when API positions are equal.
  const aId = BigInt(a.id);
  const bId = BigInt(b.id);
  return aId < bId ? -1 : aId > bId ? 1 : 0;
}

export function createRoleOrderPlan(inventory: GuildRolesResponse): PlannedRole[] | null {
  if (!inventory.userAuthority.authorized || inventory.userAuthority.reason !== 'owner' ||
      inventory.installationStatus !== 'installed' || inventory.rateLimited ||
      !inventory.lastSuccessfulCheckAt || inventory.lastSuccessfulCheckAt !== inventory.checkedAt) return null;

  const { roles, guild, botRoleContext: bot } = inventory;
  if (!bot.botHasManageRoles && !bot.botHasAdministrator) return null;
  if (!roles.length || new Set(roles.map(role => role.id)).size !== roles.length ||
      roles.some(role => !snowflake.test(role.id) || !Number.isSafeInteger(role.position) || role.position < 0)) return null;
  const everyone = roles.find(role => role.id === guild.id && role.isEveryone && role.position === 0);
  const ceiling = roles.find(role => role.id === bot.botHighestRoleId && role.isBotHighestRole && role.position === bot.botHighestRolePosition);
  if (!everyone || !ceiling || everyone.id === ceiling.id) return null;

  return [...roles].sort((a, b) => a.id === b.id ? 0 : a.id === everyone.id ? 1 : b.id === everyone.id ? -1 : compareHighestFirst(a, b))
    .map(role => ({
      role,
      anchor: role.id === everyone.id ? 'Default role'
        : role.id === ceiling.id ? 'Intendant’s highest role'
        : role.managed ? 'Managed by Discord'
        : compareHighestFirst(role, ceiling) <= 0 ? 'Above Intendant'
        : role.botHoldsRole ? 'Held by Intendant'
        : role.manageability !== 'manageable' || role.hierarchyRelation !== 'below_bot' ? 'Not verified as movable'
        : null,
    }));
}

export function movePlannedRole(rows: PlannedRole[], id: string, direction: -1 | 1): PlannedRole[] {
  const index = rows.findIndex(row => row.role.id === id);
  const next = index + direction;
  if (!rows[index] || rows[index].anchor || !rows[next] || rows[next].anchor) return rows;
  const result = [...rows];
  [result[index], result[next]] = [result[next], result[index]];
  return result;
}

export function alphabetizeRoleSegments(rows: PlannedRole[]): PlannedRole[] {
  const result: PlannedRole[] = [];
  let segment: PlannedRole[] = [];
  function flush() {
    result.push(...segment.sort((a, b) => collator.compare(a.role.name, b.role.name)));
    segment = [];
  }
  for (const row of rows) {
    if (!row.anchor) segment.push(row);
    else { flush(); result.push(row); }
  }
  flush();
  return result;
}

export function changedRoleRanks(before: PlannedRole[], after: PlannedRole[]) {
  const ranks = new Map(before.map((row, index) => [row.role.id, index + 1]));
  return after.flatMap(({ role }, index) => {
    const previous = ranks.get(role.id);
    return previous && previous !== index + 1 ? [{ role, before: previous, after: index + 1 }] : [];
  });
}

const oneLine = (value: string) => value.replace(/[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/gu, ' ').trim();

export function formatRoleOrderPlan(proposed: PlannedRole[], original: PlannedRole[]): string {
  return [
    'Intendant: Role order plan',
    'Proposed order. No Discord changes. Ranks are top to bottom.',
    '',
    ...changedRoleRanks(original, proposed).map(({ role, before, after }) => `${before} → ${after}: ${oneLine(role.name)} (${role.id})`),
    '',
    'Proposed hierarchy:',
    ...proposed.map(({ role, anchor }, index) => `${index + 1}. ${oneLine(role.name)} (${role.id})${anchor ? ' [fixed]' : ''}`),
    '',
  ].join('\r\n');
}
