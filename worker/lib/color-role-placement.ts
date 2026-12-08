import type { DiscordRole } from '../types';
import { compareRolesHighestFirst } from './roles';

export function planColorRolePlacement(roles: readonly DiscordRole[], guildId: string, botIds: readonly string[], anchorId: string, newIds: readonly string[]) {
  const order = [...roles].sort(compareRolesHighestFirst);
  const byId = new Map(order.map(role => [role.id, role]));
  const fresh = new Set(newIds);
  const bot = new Set(botIds);
  const top = order.find(role => bot.has(role.id));
  const anchor = byId.get(anchorId);
  if (!top || !anchor || anchor.id === guildId || anchor.position < 1 || anchor.position > top.position ||
      (anchor.position === top.position && anchor.id !== top.id) || fresh.has(anchorId) ||
      !newIds.length || newIds.length !== fresh.size || byId.size !== order.length ||
      !newIds.every(id => {
        const role = byId.get(id);
        return !!role && id !== guildId && !bot.has(id) && !role.managed && !Object.keys(role.tags ?? {}).length &&
          /^0+$/.test(role.permissions) && role.position > 0 && role.position < top.position;
      })) return null;

  const target = order.filter(role => !fresh.has(role.id)).map(role => role.id);
  target.splice(target.indexOf(anchorId) + 1, 0, ...newIds);
  const counts = new Map<number, number>();
  for (const role of order) counts.set(role.position, (counts.get(role.position) ?? 0) + 1);
  if (counts.get(anchor.position) !== 1) return null;

  const patch: Array<{id: string; position: number}> = [];
  for (let i = 0; i < order.length; i++) {
    const slot = order[i];
    const id = target[i];
    if (id === slot.id) continue;
    const role = byId.get(id)!;
    if (role.id === guildId || role.position <= 0 || role.position >= top.position ||
        role.managed || Object.keys(role.tags ?? {}).length || bot.has(role.id) ||
        slot.position <= 0 || slot.position >= top.position || counts.get(slot.position) !== 1) return null;
    patch.push({id, position: slot.position});
  }
  return { expectedIds: target, patch: patch.reverse() };
}
