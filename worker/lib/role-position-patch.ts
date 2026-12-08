import type { DiscordRole } from '../types';
import { isRoleStrictlyLowerThan } from './roles';

type Edit = { id: string; position: number };
const idBefore = (higher: DiscordRole, lower: DiscordRole) => BigInt(higher.id) < BigInt(lower.id);

// Discord allows equal positions and breaks ties by snowflake. Keep protected
// roles at their exact positions, and prefer existing slots where they fit.
export function buildRolePositionPatch(
  current: readonly DiscordRole[],
  orderedIds: readonly string[],
  locked: ReadonlySet<string>,
  canCrossFixed: (role: DiscordRole) => boolean = () => false,
): Edit[] | null {
  const byId = new Map(current.map(role => [role.id, role]));
  const proposed = orderedIds.map(id => byId.get(id)!);
  if (proposed.length !== current.length || proposed.some(role => !role) ||
      new Set(orderedIds).size !== current.length) return null;
  if (current.every((role, index) => role.id === orderedIds[index])) return [];
  const fixedBefore = current.filter(role => locked.has(role.id));
  const fixedAfter = proposed.filter(role => locked.has(role.id));
  if (fixedBefore.some((role, index) => role.id !== fixedAfter[index]?.id)) return null;
  let boundary = 0;
  const originalSegments = new Map<string, number>();
  for (const role of current) {
    if (locked.has(role.id)) boundary++;
    else originalSegments.set(role.id, boundary);
  }
  boundary = 0;
  for (const role of proposed) {
    if (locked.has(role.id)) boundary++;
    else if (originalSegments.get(role.id) !== boundary && !canCrossFixed(role)) return null;
  }

  const minimums = new Array<number>(proposed.length);
  for (let i = proposed.length - 1; i >= 0; i--) {
    const role = proposed[i];
    const lower = proposed[i + 1];
    const min = lower ? Math.max(1, minimums[i + 1] + (idBefore(role, lower) ? 0 : 1)) : 0;
    if (locked.has(role.id) && role.position < min) return null;
    minimums[i] = locked.has(role.id) ? role.position : min;
  }

  const edits: Edit[] = [];
  let lastPosition = 0;
  for (let i = 0; i < proposed.length; i++) {
    const role = proposed[i];
    const upper = proposed[i - 1];
    const max = upper ? lastPosition - (idBefore(upper, role) ? 0 : 1) : role.position;
    if (max < minimums[i]) return null;
    const slot = current[i].position;
    const preferred = originalSegments.get(role.id) === undefined || current[i].id === role.id ? role.position : slot;
    const position = locked.has(role.id) ? role.position : Math.min(max, Math.max(minimums[i], preferred));
    if (position !== role.position) edits.push({ id: role.id, position });
    lastPosition = position;
  }

  // Check the full projected order, including the untouchable bot/actor roles,
  // before sending a single write to Discord.
  const positions = new Map(edits.map(edit => [edit.id, edit.position]));
  const projected = proposed.map(role => ({ ...role, position: positions.get(role.id) ?? role.position }));
  if (projected.slice(0, -2).some((role, index) => !isRoleStrictlyLowerThan(projected[index + 1], role))) return null;
  return edits;
}
