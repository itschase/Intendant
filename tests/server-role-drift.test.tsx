import { expect, it } from 'vitest';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { compareServerRoles, formatRoleDrift, snapshotRoleDrift, type RoleDriftSnapshot } from '../src/lib/server-role-drift';

const role = (id: number, name: string, position: number, extra: Partial<RoleDriftSnapshot['roles'][number]> = {}) => ({
  id: String(100000000000000000n + BigInt(id)), name, position, permissions: '0', hoist: false, mentionable: false, color: null, labels: [], ...extra,
});
const snapshot = (roles: RoleDriftSnapshot['roles']): RoleDriftSnapshot => ({ checkedAt: 'now', roles });

it('uses only fresh verified installed inventories and excludes managed and default roles', async () => {
  const value = await new FixturePreviewAdapter('dual_operator', 'normal').getGuildRoles('100000000000000001');
  const complete = snapshotRoleDrift(value);
  expect(complete?.roles.some(role => role.name === 'Event Crew')).toBe(true);
  expect(complete?.roles.some(role => role.name === '@everyone')).toBe(false);
  expect(complete?.roles.find(role => role.id === value.botRoleContext.botHighestRoleId)).toBeUndefined();
  expect(snapshotRoleDrift({ ...value, lastSuccessfulCheckAt: null })).toBeNull();
  expect(snapshotRoleDrift({ ...value, rateLimited: true })).toBeNull();
  expect(snapshotRoleDrift({ ...value, installationStatus: 'not_installed' })).toBeNull();
  expect(snapshotRoleDrift({ ...value, roles: [...value.roles, value.roles[0]] })).toBeNull();
});

it('marks missing and extra roles and does not guess among duplicates', () => {
  const result = compareServerRoles(snapshot([role(1, 'Squad', 3), role(2, 'Crew', 2), role(3, 'crew', 1)]),
    snapshot([role(4, 'Lead', 2), role(5, 'CREW', 1)]));
  expect(result.map(row => [row.key, row.state])).toEqual([['crew', 'ambiguous'], ['lead', 'extra'], ['squad', 'missing']]);
  expect(result[0]).toMatchObject({ baseline: ['Crew', 'crew'], compared: ['CREW'], differences: [] });
});

it('compares relative ranks independent of absolute offsets and extra roles', () => {
  const ref = snapshot([role(1, 'First', 40), role(2, 'Second', 10)]);
  const target = snapshot([role(3, 'Extra', 90), role(4, 'First', 72), role(5, 'Second', 1)]);
  expect(compareServerRoles(ref, target).filter(row => row.state !== 'matching').map(row => row.key)).toEqual(['extra']);
  const swapped = snapshot([role(4, 'First', 1), role(5, 'Second', 72)]);
  expect(compareServerRoles(ref, swapped)).toMatchObject([
    { state: 'changed', differences: [{ field: 'Rank among shared roles', baseline: '1', compared: '2' }] },
    { state: 'changed', differences: [{ field: 'Rank among shared roles', baseline: '2', compared: '1' }] },
  ]);
  expect(compareServerRoles(ref, snapshot([role(4, 'First', 10), role(5, 'Second', 10)]))
    .every(row => row.state === 'matching')).toBe(true);
});

it('reports direct settings and raw permission drift, even for an unnamed bit', () => {
  const reference = snapshot([role(1, 'Creator', 2)]);
  const compared = snapshot([role(2, 'creator', 2, { hoist: true, mentionable: true, color: '#ff0000', permissions: String(1n << 60n) })]);
  const rows = compareServerRoles(reference, compared);
  expect(rows[0].differences.map(row => row.field)).toEqual(['Name', 'Show separately', 'Anyone can mention', 'Color', 'Server permission bits']);
  const exported = formatRoleDrift('Home\nImposter', 'Backup', rows);
  expect(exported).toContain('Reference: Home Imposter');
  expect(exported).toContain('Different setup: Creator');
  expect(exported).not.toContain(reference.roles[0].id);
});
