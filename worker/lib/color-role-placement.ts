import type { DiscordRole } from '../types';
import { compareRolesHighestFirst } from './roles';
import { buildRolePositionPatch } from './role-position-patch';

export function planColorRolePlacement(roles: readonly DiscordRole[], guildId: string, botIds: readonly string[], anchorId: string, newIds: readonly string[]) {
  const order = [...roles].sort((a, b) => a.id === b.id ? 0 : a.id === guildId ? 1 : b.id === guildId ? -1 : compareRolesHighestFirst(a, b));
  const byId = new Map(order.map(role => [role.id, role]));
  const fresh = new Set(newIds);
  const bot = new Set(botIds);
  const top = order.find(role => bot.has(role.id));
  const anchor = byId.get(anchorId);
  if (!top || !anchor || anchor.id === guildId || anchor.position < 1 || compareRolesHighestFirst(anchor, top) < 0 ||
      fresh.has(anchorId) || !newIds.length || newIds.length !== fresh.size || byId.size !== order.length ||
      !newIds.every(id => {
        const role = byId.get(id);
        return !!role && id !== guildId && !bot.has(id) && !role.managed && !Object.keys(role.tags ?? {}).length &&
          /^0+$/.test(role.permissions) && role.position > 0 && compareRolesHighestFirst(role, top) > 0;
      })) return null;

  const target = order.filter(role => !fresh.has(role.id)).map(role => role.id);
  target.splice(target.indexOf(anchorId) + 1, 0, ...newIds);
  // The requested anchor stays put, as do managed roles and all bot-held roles.
  const locked = new Set(order.filter(role => role.id === guildId || role.id === anchorId ||
    bot.has(role.id) || role.managed || Object.keys(role.tags ?? {}).length ||
    compareRolesHighestFirst(role, top) <= 0).map(role => role.id));
  const patch = buildRolePositionPatch(order, target, locked, role => fresh.has(role.id));
  return patch ? { expectedIds: target, patch: patch.reverse() } : null;
}
