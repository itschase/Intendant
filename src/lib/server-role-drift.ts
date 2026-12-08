import type { GuildRolesResponse } from '../../shared/types';

export type RoleDriftSnapshot = {
  checkedAt: string;
  roles: { id: string; name: string; position: number; permissions: string; hoist: boolean; mentionable: boolean;
    color: string | null; labels: { key: string; label: string }[] }[];
};
type Role = RoleDriftSnapshot['roles'][number];
export type RoleDriftState = 'changed' | 'missing' | 'extra' | 'ambiguous' | 'matching';
export const roleDriftLabels: Record<RoleDriftState, string> = {
  changed: 'Different setup', missing: 'Missing here', extra: 'Only here', ambiguous: 'Duplicate names', matching: 'Matches',
};
export type RoleDriftRow = {
  key: string; label: string; state: RoleDriftState;
  baseline: string[]; compared: string[];
  differences: { field: string; baseline: string; compared: string }[];
};
const normalize = (name: string) => name.trim().normalize('NFC').toLowerCase();

export function snapshotRoleDrift(value: GuildRolesResponse): RoleDriftSnapshot | null {
  if (value.installationStatus !== 'installed' || !value.userAuthority.authorized || value.rateLimited ||
      !value.checkedAt || value.lastSuccessfulCheckAt !== value.checkedAt || !value.roles.length ||
      value.roles.length > 300 || new Set(value.roles.map(r => r.id)).size !== value.roles.length ||
      value.roles.some(r => !/^\d{17,20}$/.test(r.id) || !Number.isSafeInteger(r.position) || r.position < 0 ||
        !/^\d{1,40}$/.test(r.rawPermissions) || typeof r.name !== 'string' || !normalize(r.name)) ||
      !value.roles.some(r => r.id === value.guild.id && r.isEveryone)) return null;
  return { checkedAt: value.checkedAt, roles: value.roles.filter(r => !r.isEveryone && !r.managed && r.id !== value.guild.id)
    .map(r => ({ id: r.id, name: r.name, position: r.position, permissions: r.rawPermissions, hoist: r.hoist,
      mentionable: r.mentionable, color: r.colorHex, labels: r.meaningfulPermissions.map(({ key, label }) => ({ key, label })) })) };
}

function group(roles: Role[]) {
  const groups = new Map<string, Role[]>();
  for (const role of roles) {
    const key = normalize(role.name);
    const entries = groups.get(key);
    if (entries) entries.push(role);
    else groups.set(key, [role]);
  }
  return groups;
}

function relativeRanks(roles: Role[]) {
  const counts = new Map<number, number>();
  for (const r of roles) counts.set(r.position, (counts.get(r.position) ?? 0) + 1);
  return new Map([...roles].sort((a, b) => b.position - a.position || (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
    .map((r, i) => [r.id, counts.get(r.position) === 1 ? i + 1 : null]));
}

export function compareServerRoles(baseline: RoleDriftSnapshot, compared: RoleDriftSnapshot): RoleDriftRow[] {
  const a = group(baseline.roles), b = group(compared.roles);
  const keys = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x.localeCompare(y));
  const common = keys.filter(key => a.get(key)?.length === 1 && b.get(key)?.length === 1);
  const ranksA = relativeRanks(common.map(key => a.get(key)![0]));
  const ranksB = relativeRanks(common.map(key => b.get(key)![0]));
  const offOn = (on: boolean) => on ? 'On' : 'Off';
  return keys.map(key => {
    const foundA = a.get(key) ?? [], foundB = b.get(key) ?? [];
    const row: RoleDriftRow = { key, label: (foundA[0] ?? foundB[0]).name,
      baseline: foundA.map(role => role.name), compared: foundB.map(role => role.name),
      state: 'matching', differences: [] };
    if (foundA.length > 1 || foundB.length > 1) { row.state = 'ambiguous'; return row; }
    if (!foundA.length) { row.state = 'extra'; return row; }
    if (!foundB.length) { row.state = 'missing'; return row; }

    const [x] = foundA, [y] = foundB;
    const add = (field: string, baseline: string, compared: string) => {
      if (baseline !== compared) row.differences.push({ field, baseline, compared });
    };
    add('Name', x.name, y.name);
    add('Show separately', offOn(x.hoist), offOn(y.hoist));
    add('Anyone can mention', offOn(x.mentionable), offOn(y.mentionable));
    add('Color', x.color ?? 'Default', y.color ?? 'Default');
    const rankA = ranksA.get(x.id), rankB = ranksB.get(y.id);
    if (rankA && rankB) add('Rank among shared roles', String(rankA), String(rankB));
    if (BigInt(x.permissions) !== BigInt(y.permissions)) {
      const xKeys = new Set(x.labels.map(p => p.key)), yKeys = new Set(y.labels.map(p => p.key));
      const onlyX = x.labels.filter(p => !yKeys.has(p.key)).map(p => p.label);
      const onlyY = y.labels.filter(p => !xKeys.has(p.key)).map(p => p.label);
      row.differences.push({ field: 'Server permission bits', baseline: x.permissions, compared: y.permissions });
      if (onlyX.length || onlyY.length) row.differences.push({ field: 'Permissions only on this side',
        baseline: onlyX.join(', ') || 'None named', compared: onlyY.join(', ') || 'None named' });
    }
    row.state = row.differences.length ? 'changed' : 'matching';
    return row;
  });
}

const line = (value: string) => value.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, ' ');
export function formatRoleDrift(baseline: string, compared: string, rows: RoleDriftRow[]) {
  return [
    'Intendant role comparison', 'Reference: ' + line(baseline), 'Compared: ' + line(compared), '',
    'Direct role settings only. No Discord changes.',
    ...rows.filter(row => row.state !== 'matching').flatMap(row => [
      '', roleDriftLabels[row.state] + ': ' + line(row.label),
      ...row.differences.map(d => line(d.field + ': ' + d.baseline + ' -> ' + d.compared)),
      ...(row.state === 'ambiguous' ? ['Matching names: reference ' + row.baseline.length + ', compared ' + row.compared.length] : []),
    ]),
  ].join('\r\n');
}
