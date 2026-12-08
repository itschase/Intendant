import type { GuildRoleItem, RoleMeaningfulPermission } from '../../shared/types';

export const ATLAS_LIMIT = 4;
export const ATLAS_PAGE_SIZE = 20;
export type AtlasMatch = 'all' | 'any';
export type AtlasPlacement = 'all' | 'manageable' | 'blocked' | 'unknown';

export function indexRoleGrants(roles: readonly GuildRoleItem[]) {
  const entries = new Map<string, { permission: RoleMeaningfulPermission; roles: Set<string> }>();
  for (const role of roles) {
    for (const permission of role.meaningfulPermissions) {
      const entry = entries.get(permission.key) ?? { permission, roles: new Set<string>() };
      entry.roles.add(role.id);
      entries.set(permission.key, entry);
    }
  }
  return [...entries.values()].sort((a, b) =>
    a.permission.label.localeCompare(b.permission.label) || a.permission.key.localeCompare(b.permission.key));
}

export function findPermissionAtlasRoles(roles: readonly GuildRoleItem[], keys: readonly string[],
  match: AtlasMatch, placement: AtlasPlacement, historical: boolean) {
  if (!keys.length) return [];
  return roles.flatMap(role => {
    const position = role.manageability === 'manageable' ? 'manageable'
      : role.manageability === 'unknown' ? 'unknown' : 'blocked';
    if (!historical && placement !== 'all' && placement !== position) return [];
    const granted = new Set(role.meaningfulPermissions.map(grant => grant.key));
    const matched = keys.filter(key => granted.has(key));
    return (match === 'all' ? matched.length === keys.length : matched.length > 0)
      ? [{ role, matched }] : [];
  });
}
