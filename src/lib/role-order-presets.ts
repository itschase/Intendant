import { cleanRoleViewName, sameRoleViewName } from './role-organizer';
import type { PlannedRole } from './role-order-plan';

export const MAX_ORDER_PRESETS = 8;
const snowflake = /^\d{17,20}$/;
type Store = Pick<Storage, 'getItem' | 'setItem'>;
export type OrderPreset = { name: string; orderedIds: string[] };

export function roleOrderStorageKey(accountId: string | null | undefined, guildId: string, fixture: boolean) {
  return accountId && snowflake.test(accountId) && snowflake.test(guildId)
    ? ['intendant.role-order.v1', fixture ? 'demo' : 'live', accountId, guildId].join(':') : null;
}

export function readRoleOrderPresets(store: Store, key: string): OrderPreset[] {
  const raw = store.getItem(key);
  if (!raw || raw.length > 64_000) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const output: OrderPreset[] = [];
    for (const item of value.slice(0, MAX_ORDER_PRESETS)) {
      if (!item || typeof item.name !== 'string' || !item.name || item.name !== cleanRoleViewName(item.name) ||
          !Array.isArray(item.orderedIds) || item.orderedIds.length < 1 || item.orderedIds.length > 300 ||
          !item.orderedIds.every((id: unknown) => typeof id === 'string' && snowflake.test(id)) ||
          new Set(item.orderedIds).size !== item.orderedIds.length ||
          output.some(row => sameRoleViewName(row.name, item.name))) continue;
      output.push({ name: item.name, orderedIds: item.orderedIds });
    }
    return output;
  } catch { return []; }
}

export function writeRoleOrderPresets(store: Store, key: string, value: OrderPreset[]) {
  if (value.length > MAX_ORDER_PRESETS) throw new Error('Saved orders are full.');
  store.setItem(key, JSON.stringify(value));
}

/** A saved order is never a live apply. Reuse only the same roles and current movable groups. */
export function restoreRoleOrder(current: PlannedRole[], preset: OrderPreset): PlannedRole[] | null {
  if (preset.orderedIds.length !== current.length || new Set(preset.orderedIds).size !== current.length) return null;
  const roles = new Map<string, { segment: number; row: PlannedRole }>();
  let segment = 0;
  const currentSegments = current.map(row => {
    if (row.anchor) segment++;
    roles.set(row.role.id, { segment, row });
    return segment;
  });
  const ordered: PlannedRole[] = [];
  for (let i = 0; i < current.length; i++) {
    const candidate = roles.get(preset.orderedIds[i]);
    if (!candidate || candidate.segment !== currentSegments[i] ||
        ((candidate.row.anchor || current[i].anchor) && candidate.row.role.id !== current[i].role.id)) return null;
    ordered.push(candidate.row);
  }
  return ordered;
}
