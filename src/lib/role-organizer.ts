import type { GuildRoleItem } from '../../shared/types';
import type { RoleFilter } from './routing';

export const ROLE_SORTS = {
  discord: 'Discord order',
  name: 'Name A–Z',
  name_desc: 'Name Z–A',
  color: 'Role color',
  hoisted: 'Displayed separately first',
  manageable: 'Manageable by bot first',
  administrator: 'Administrator first',
} as const;
export type RoleSort = keyof typeof ROLE_SORTS;
export type RoleViewSettings = { filter: RoleFilter; searchQuery: string; sort: RoleSort };
export type SavedRoleView = RoleViewSettings & { name: string };
export const ROLE_VIEW_LIMIT = 8;
const filters = ['all', 'manageable', 'above_bot', 'managed', 'elevated'] as const;
const manageabilityOrder: GuildRoleItem['manageability'][] = [
  'manageable', 'blocked_missing_permission', 'blocked_hierarchy', 'blocked_bot_highest',
  'blocked_managed', 'blocked_everyone', 'unknown',
];
const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function roleViewStorageKey(accountId: string | undefined, guildId: string | undefined, fixture: boolean): string | null {
  if (!accountId || !guildId || !/^[\w-]{1,80}$/.test(accountId) || !/^\d{17,20}$/.test(guildId)) return null;
  return ['intendant:role-views:v1', fixture ? 'fixture' : 'live', accountId, guildId].join(':');
}
export function isRoleSort(value: unknown): value is RoleSort {
  return typeof value === 'string' && Object.hasOwn(ROLE_SORTS, value);
}
export function cleanRoleViewName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, 48).trim();
}
export function sameRoleViewName(a: string, b: string): boolean {
  return a.normalize('NFKC').toLocaleLowerCase() === b.normalize('NFKC').toLocaleLowerCase();
}
type BrowserStorage = Pick<Storage, 'getItem' | 'setItem'>;
export function readRoleViews(storage: BrowserStorage, key: string): SavedRoleView[] {
  const raw = storage.getItem(key);
  if (!raw || raw.length > 4096) return [];
  try {
    const decoded: unknown = JSON.parse(raw);
    if (!Array.isArray(decoded)) return [];
    const rows: SavedRoleView[] = [];
    for (const value of (decoded as unknown[]).slice(0, ROLE_VIEW_LIMIT)) {
      if (!value || typeof value !== 'object') continue;
      const row = value as Partial<SavedRoleView>;
      if (typeof row.name !== 'string' || !row.name || cleanRoleViewName(row.name) !== row.name ||
          typeof row.searchQuery !== 'string' || row.searchQuery.length > 64 ||
          !row.filter || !filters.includes(row.filter) || !isRoleSort(row.sort) ||
          rows.some(existing => sameRoleViewName(existing.name, row.name!))) continue;
      rows.push({ name: row.name, filter: row.filter, searchQuery: row.searchQuery, sort: row.sort });
    }
    return rows;
  } catch { return []; }
}
export function writeRoleViews(storage: BrowserStorage, key: string, views: SavedRoleView[]) {
  if (views.length > ROLE_VIEW_LIMIT) throw new Error('Saved role views are full.');
  storage.setItem(key, JSON.stringify(views));
}

export function roleColor(value: string | null): string | undefined {
  return value && /^#[a-f\d]{6}$/i.test(value) && value !== '#000000' ? value.toUpperCase() : undefined;
}

function colorHue(hex: string) {
  const [r, g, b] = [1, 3, 5].map(start => Number.parseInt(hex.slice(start, start + 2), 16));
  const min = Math.min(r, g, b), max = Math.max(r, g, b), width = max - min;
  if (!width) return 360 + max / 255; // Grays follow colors, dark to light.
  const hue = max === r ? (g - b) / width : max === g ? 2 + (b - r) / width : 4 + (r - g) / width;
  return (hue * 60 + 360) % 360;
}

export function sortVisibleRoles<T extends GuildRoleItem>(roles: readonly T[], sort: RoleSort): readonly T[] {
  if (sort === 'discord') return roles; // Keep Discord's real tie order, not a guessed position sort.
  const byName = (a: T, b: T) => nameCollator.compare(a.name, b.name);
  if (sort === 'name' || sort === 'name_desc') return [...roles].sort((a, b) => byName(a, b) * (sort === 'name_desc' ? -1 : 1));
  if (sort === 'hoisted') return [...roles].sort((a, b) => Number(b.hoist) - Number(a.hoist));
  if (sort === 'administrator') return [...roles].sort((a, b) => Number(b.hasAdministrator) - Number(a.hasAdministrator));
  if (sort === 'manageable') return [...roles].sort((a, b) => manageabilityOrder.indexOf(a.manageability) - manageabilityOrder.indexOf(b.manageability));
  return roles.map(role => {
    const color = roleColor(role.colorHex);
    return { role, hue: color ? colorHue(color) : 362 };
  }).sort((a, b) => a.hue - b.hue).map(row => row.role);
}
