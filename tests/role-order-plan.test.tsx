// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { RoleOrderPlan } from '@/components/RoleOrderPlan';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { alphabetizeRoleSegments, createRoleOrderPlan, movePlannedRole } from '@/lib/role-order-plan';
import type { GuildRoleItem } from '../shared/types';

const guildId = '100000000000000001';
const read = async () => structuredClone(await new FixturePreviewAdapter('alder_owner', 'normal').getGuildRoles(guildId));
afterEach(cleanup);

it('sorts tied positions by ascending numeric snowflake, keeps anchors fixed, and only sorts within movable groups', async () => {
  const inventory = await read();
  const memberRole = inventory.roles.find(role => role.name === 'Event Crew')!;
  const make = (suffix: string, name: string, position: number, managed = false): GuildRoleItem => ({
    ...memberRole, id: '100000000000000' + suffix, name, position, managed,
  });
  inventory.roles.push(make('200', 'Zulu', 1), make('201', 'Aardvark', 1), make('199', 'Fixed between groups', 1, true));
  const rows = createRoleOrderPlan(inventory)!;
  const byName = rows.map(row => row.role.name);
  expect(byName.slice(-6)).toEqual(['Moderator', 'Event Crew', 'Fixed between groups', 'Zulu', 'Aardvark', '@everyone']);
  const role = rows.find(row => row.role.name === 'Zulu')!.role;
  expect(movePlannedRole(rows, role.id, -1)).toBe(rows);
  expect(alphabetizeRoleSegments(rows).map(row => row.role.name).slice(-6))
    .toEqual(['Event Crew', 'Moderator', 'Fixed between groups', 'Aardvark', 'Zulu', '@everyone']);
  expect(movePlannedRole(rows, role.id, 1).map(row => row.role.name).slice(-3)).toEqual(['Aardvark', 'Zulu', '@everyone']);
});

it('requires current owner evidence and verified bot hierarchy; protected roles cannot move even if marked manageable', async () => {
  const inventory = await read();
  expect(createRoleOrderPlan({ ...inventory, userAuthority: { ...inventory.userAuthority, reason: 'manage_guild' } })).toBeNull();
  expect(createRoleOrderPlan({ ...inventory, rateLimited: true })).toBeNull();
  expect(createRoleOrderPlan({ ...inventory, lastSuccessfulCheckAt: 'old' })).toBeNull();
  expect(createRoleOrderPlan({ ...inventory, roles: inventory.roles.slice(0, -1) })).toBeNull();
  expect(createRoleOrderPlan({
    ...inventory, botRoleContext: { ...inventory.botRoleContext, botHasManageRoles: false, botHasAdministrator: false },
  })).toBeNull();
  inventory.roles = inventory.roles.map(role => ({ ...role, manageability: 'manageable' }));
  const rows = createRoleOrderPlan(inventory)!;
  for (const name of ['Community Admin', 'Intendant', 'Server Booster', '@everyone']) {
    const row = rows.find(entry => entry.role.name === name)!;
    expect(row.anchor).not.toBeNull();
    expect(movePlannedRole(rows, row.role.id, 1)).toBe(rows);
  }
});

it('previews, exports and undoes a proposed fixture order without mutating inventory, and resets on stale or changed evidence', async () => {
  const inventory = await read();
  const { rerender } = render(<RoleOrderPlan inventory={inventory} />);
  const list = () => screen.getByRole('list', { name: 'Proposed role hierarchy' });
  const tail = () => within(list()).getAllByRole('listitem').slice(-3).map(item => item.textContent);
  expect(tail()).toEqual([expect.stringContaining('Moderator'), expect.stringContaining('Event Crew'), expect.stringContaining('@everyone')]);
  expect(screen.getByRole('button', { name: 'Move up: Moderator' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Move up: Moderator' }));
  expect(screen.queryByRole('list', { name: 'Role rank changes' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Move up: Event Crew' }));
  expect(tail()).toEqual([expect.stringContaining('Event Crew'), expect.stringContaining('Moderator'), expect.stringContaining('@everyone')]);
  const exportPlan = screen.getByRole('link', { name: 'Download plan' });
  expect(decodeURIComponent(exportPlan.getAttribute('href') ?? '')).toContain('No Discord changes');
  expect(inventory.roles.find(role => role.name === 'Event Crew')?.position).toBe(1);
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.queryByRole('link', { name: 'Download plan' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /Sort movable groups/ }));
  expect(screen.getByRole('link', { name: 'Download plan' })).toBeInTheDocument();
  rerender(<RoleOrderPlan inventory={inventory} stale />);
  expect(screen.queryByRole('link', { name: 'Download plan' })).toBeNull();
  rerender(<RoleOrderPlan inventory={inventory} />);
  expect(screen.queryByRole('list', { name: 'Role rank changes' })).toBeNull();
});
