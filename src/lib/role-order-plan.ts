import type { GuildRoleItem, GuildRolesResponse } from '../../shared/types';

export type PlannedRole = { role: GuildRoleItem; anchor: string | null };
export type RoleReorderPlan = { expected: { id: string; position: number }[]; orderedIds: string[] };
type ActorHierarchy = { lockedRoleIds?: readonly string[] };

export function makeRoleReorderPlan(before: PlannedRole[], proposed: PlannedRole[]): RoleReorderPlan {
  return {
    expected: before.map(({ role }) => ({ id: role.id, position: role.position })),
    orderedIds: proposed.map(({ role }) => role.id),
  };
}

const snowflake = /^\d{17,20}$/;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compareHighestFirst(a: GuildRoleItem, b: GuildRoleItem): number {
  if (a.position !== b.position) return b.position - a.position;
  // Discord uses the smaller snowflake first when API positions are equal.
  const aId = BigInt(a.id);
  const bId = BigInt(b.id);
  return aId < bId ? -1 : aId > bId ? 1 : 0;
}

export function createRoleOrderPlan(inventory: GuildRolesResponse, actor: ActorHierarchy = {}): PlannedRole[] | null {
  if (!inventory.userAuthority.authorized ||
      inventory.installationStatus !== 'installed' || inventory.rateLimited ||
      !inventory.lastSuccessfulCheckAt || inventory.lastSuccessfulCheckAt !== inventory.checkedAt) return null;

  const { roles, guild, botRoleContext: bot } = inventory;
  if (!bot.botHasManageRoles && !bot.botHasAdministrator) return null;
  if (!roles.length || new Set(roles.map(role => role.id)).size !== roles.length ||
      roles.some(role => !snowflake.test(role.id) || !Number.isSafeInteger(role.position) || role.position < 0)) return null;
  const everyone = roles.find(role => role.id === guild.id && role.isEveryone && role.position === 0);
  const ceiling = roles.find(role => role.id === bot.botHighestRoleId && role.isBotHighestRole && role.position === bot.botHighestRolePosition);
  if (!everyone || !ceiling || everyone.id === ceiling.id) return null;
  const owner = inventory.userAuthority.reason === 'owner';
  if (!owner && (!actor.lockedRoleIds || !actor.lockedRoleIds.includes(everyone.id) || !actor.lockedRoleIds.includes(ceiling.id))) return null;
  if (actor.lockedRoleIds?.some(id => !roles.some(role => role.id === id))) return null;
  const locked = new Set(actor.lockedRoleIds);
  return [...roles].sort((a, b) => a.id === b.id ? 0 : a.id === everyone.id ? 1 : b.id === everyone.id ? -1 : compareHighestFirst(a, b))
    .map(role => ({
      role,
      anchor: role.id === everyone.id ? 'Default role'
        : role.id === ceiling.id ? 'Intendant’s highest role'
        : role.managed || role.managedReason ? 'Managed by Discord'
        : compareHighestFirst(role, ceiling) <= 0 ? 'Above Intendant'
        : role.botHoldsRole ? 'Held by Intendant'
        : locked.has(role.id) ? 'Restricted by current role access'
        : role.manageability !== 'manageable' || role.hierarchyRelation !== 'below_bot' ? 'Not verified as movable'
        : null,
    }));
}

export function roleSegmentBounds(rows: PlannedRole[], index: number): [number, number] | null {
  if (!rows[index] || rows[index].anchor) return null;
  let start = index;
  let end = index;
  while (start > 0 && !rows[start - 1].anchor) start--;
  while (end + 1 < rows.length && !rows[end + 1].anchor) end++;
  return [start, end];
}

export function movePlannedRoleToIndex(rows: PlannedRole[], id: string, next: number): PlannedRole[] {
  const index = rows.findIndex(row => row.role.id === id);
  const bounds = roleSegmentBounds(rows, index);
  if (!bounds || !Number.isInteger(next) || next === index || next < bounds[0] || next > bounds[1]) return rows;
  const result = [...rows];
  const [moved] = result.splice(index, 1);
  result.splice(next, 0, moved);
  return result;
}

export function movePlannedRole(rows: PlannedRole[], id: string, direction: -1 | 1): PlannedRole[] {
  return movePlannedRoleToIndex(rows, id, rows.findIndex(row => row.role.id === id) + direction);
}
// A selected block keeps its current top-to-bottom order.
export function movePlannedRoleBlock(rows: PlannedRole[], ids: ReadonlySet<string>, targetId: string, after: boolean): PlannedRole[] {
  const target = rows.find(row => row.role.id === targetId);
  const selected = rows.filter(row => ids.has(row.role.id));
  if (!target || ids.has(targetId) || !selected.length || selected.length !== ids.size || selected.some(row => row.anchor)) return rows;

  const ranks = new Map(rows.map((row, index) => [row.role.id, index]));
  const originalTarget = ranks.get(targetId)!;
  const gap = originalTarget + (after ? 1 : 0);
  const ceiling = rows.findIndex(row => row.role.isBotHighestRole);
  if (gap <= ceiling || (target.role.isEveryone && after)) return rows;

  for (const row of selected) {
    const old = ranks.get(row.role.id)!;
    const crossed = rows.slice(Math.min(old, gap), Math.max(old, gap)).filter(candidate => candidate.anchor);
    const neutralColor = Boolean(row.role.colorHex) && /^0+$/.test(row.role.rawPermissions);
    if (crossed.some(fixed => !neutralColor || fixed.role.isEveryone || fixed.role.isBotHighestRole ||
      fixed.role.hierarchyRelation !== 'below_bot' || fixed.anchor === 'Restricted by current role access')) return rows;
  }

  const rest = rows.filter(row => !ids.has(row.role.id));
  rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, ...selected);
  return rest.every((row, index) => row === rows[index]) ? rows : rest;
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
