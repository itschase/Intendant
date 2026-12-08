import { expect, it } from 'vitest';
import { planColorRolePlacement } from '../worker/lib/color-role-placement';
import type { DiscordRole } from '../worker/types';

const id = (i: number) => `19500000000000000${i}`;
const roles: DiscordRole[] = [
  { id: id(1), name: 'Intendant', position: 7, permissions: '268435456', managed: true },
  { id: id(2), name: 'Anchor', position: 6, permissions: '8' },
  { id: id(3), name: 'Keep above bottom', position: 5, permissions: '0' },
  { id: id(4), name: 'Original below', position: 4, permissions: '0' },
  { id: id(6), name: 'B', position: 3, permissions: '0' },
  { id: id(5), name: 'A', position: 2, permissions: '0' },
  { id: id(0), name: '@everyone', position: 0, permissions: '0' },
];

it('moves new roles in request order below the anchor without changing pre-existing relative order', () => {
  const plan = planColorRolePlacement(roles, id(0), [id(1)], id(2), [id(5), id(6)]);
  expect(plan?.expectedIds).toEqual([1, 2, 5, 6, 3, 4, 0].map(id));
  expect(plan?.patch).toEqual([{id: id(4), position: 2}, {id: id(3), position: 3}, {id: id(6), position: 4}, {id: id(5), position: 5}]);
});

it('refuses invalid anchors and elevated roles, but can place across an unchanged managed role', () => {
  const plan = (input: DiscordRole[], anchor = id(2)) => planColorRolePlacement(input, id(0), [id(1)], anchor, [id(5), id(6)]);
  expect(plan(roles, id(0))).toBeNull();
  const crossed = plan(roles.map(r => r.id === id(3) ? { ...r, managed: true } : r));
  expect(crossed?.expectedIds).toEqual([1, 2, 5, 6, 3, 4, 0].map(id));
  expect(crossed?.patch.some(edit => edit.id === id(3))).toBe(false);
  expect(plan(roles.map(r => r.id === id(4) ? { ...r, position: 5 } : r))?.expectedIds).toEqual([1, 2, 5, 6, 3, 4, 0].map(id));
  expect(plan(roles.map(r => r.id === id(6) ? { ...r, permissions: '8' } : r))).toBeNull();
});

it('places newly created colors that are both at Discord position one', () => {
  const tied = roles.map(role => [id(5), id(6)].includes(role.id) ? { ...role, position: 1 } : role);
  const result = planColorRolePlacement(tied, id(0), [id(1)], id(2), [id(5), id(6)]);
  expect(result?.expectedIds).toEqual([1, 2, 5, 6, 3, 4, 0].map(id));
  expect(result?.patch.map(edit => edit.id)).not.toContain(id(2));
  expect(result?.patch.map(edit => edit.id)).not.toContain(id(1));
});
