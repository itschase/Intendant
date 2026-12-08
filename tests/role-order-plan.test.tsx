// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RoleOrderPlan } from '@/components/RoleOrderPlan';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { alphabetizeRoleSegments, createRoleOrderPlan, movePlannedRole, movePlannedRoleToIndex, type RoleReorderPlan } from '@/lib/role-order-plan';
import type { GuildRoleItem } from '../shared/types';

const guildId = '100000000000000001';
const read = async () => structuredClone(await new FixturePreviewAdapter('alder_owner', 'normal').getGuildRoles(guildId));
afterEach(cleanup);

it('sorts by numeric snowflake without locking ordinary roles with shared positions', async () => {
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
  expect(rows.find(row => row.role.id === role.id)?.anchor).toBeNull();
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

it('uses verified manager locks and prevents every move across an anchor', async () => {
  const inventory = await read();
  const manager = { ...inventory, userAuthority: { ...inventory.userAuthority, reason: 'manage_guild' as const } };
  const moderator = inventory.roles.find(role => role.name === 'Moderator')!;
  const event = inventory.roles.find(role => role.name === 'Event Crew')!;
  expect(createRoleOrderPlan(manager)).toBeNull();
  expect(createRoleOrderPlan(manager, { lockedRoleIds: [] })).toBeNull();
  const locks = [inventory.guild.id, inventory.botRoleContext.botHighestRoleId!, event.id];
  const rows = createRoleOrderPlan(manager, { lockedRoleIds: locks })!;
  expect(rows.find(row => row.role.id === event.id)?.anchor).toBe('Restricted by current role access');
  expect(movePlannedRoleToIndex(rows, moderator.id, rows.findIndex(row => row.role.id === event.id))).toBe(rows);
  expect(createRoleOrderPlan(manager, { lockedRoleIds: [...locks, '100000000000000999'] })).toBeNull();
});

it('moves directly to an allowed rank and gives the review control exact expected positions', async () => {
  const inventory = await read();
  const original = createRoleOrderPlan(inventory)!;
  const moderatorIndex = original.findIndex(row => row.role.name === 'Moderator');
  const event = original.find(row => row.role.name === 'Event Crew')!;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const review = vi.fn<(plan: RoleReorderPlan, disabled: boolean) => React.ReactNode>(() => <p>Review control</p>);
  render(<RoleOrderPlan inventory={inventory} renderApply={review} />);
  expect(review.mock.calls.at(-1)?.[1]).toBe(true);
  const rank = screen.getByRole('combobox', { name: 'Move to rank: Event Crew' });
  fireEvent.keyDown(rank, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'Rank ' + (moderatorIndex + 1) }));
  const [plan, disabled] = review.mock.calls.at(-1)!;
  expect(disabled).toBe(false);
  expect(plan.expected).toEqual(original.map(({ role }) => ({ id: role.id, position: role.position })));
  expect(plan.orderedIds[moderatorIndex]).toBe(event.role.id);
});

it('uses an internal drag handle and moves only within the same unlocked group', async () => {
  const inventory = await read();
  render(<RoleOrderPlan inventory={inventory} />);
  const rows = within(screen.getByRole('list', { name: 'Proposed role hierarchy' })).getAllByRole('listitem');
  const eventRow = rows.find(row => within(row).queryByText('Event Crew'))!;
  const moderatorRow = rows.find(row => within(row).queryByText('Moderator'))!;
  const defaultRow = rows.find(row => within(row).queryByText('@everyone'))!;
  const dataTransfer = { setData: vi.fn(), effectAllowed: 'none', dropEffect: 'none' };
  const handle = eventRow.querySelector('[draggable="true"]')!;
  fireEvent.dragStart(handle, { dataTransfer });
  fireEvent.drop(defaultRow, { dataTransfer });
  expect(screen.queryByRole('list', { name: 'Role rank changes' })).toBeNull();
  fireEvent.dragStart(handle, { dataTransfer });
  fireEvent.dragOver(moderatorRow, { dataTransfer });
  fireEvent.drop(moderatorRow, { dataTransfer });
  expect(screen.getByRole('list', { name: 'Role rank changes' })).toHaveTextContent('Event Crew');
});

it('checks tied colors and moves both with one drag, keeping their order', async () => {
  const inventory = await read();
  const source = inventory.roles.find(role => role.name === 'Event Crew')!;
  const colors = ['Cyber Mint', 'Laser Coral'].map((name, index) => ({
    ...source, id: '10000000000000020' + index, position: 1, name, colorHex: '#99FF99', rawPermissions: '0',
  }));
  inventory.roles.push(...colors);
  const original = createRoleOrderPlan(inventory)!;
  const review = vi.fn<(plan: RoleReorderPlan, disabled: boolean) => React.ReactNode>(() => null);
  render(<RoleOrderPlan inventory={inventory} renderApply={review} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cyber Mint' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Laser Coral' }));
  expect(screen.getByText('2 selected')).toBeInTheDocument();
  const rows = within(screen.getByRole('list', { name: 'Proposed role hierarchy' })).getAllByRole('listitem');
  const mint = rows.find(row => within(row).queryByText('Cyber Mint'))!;
  const moderator = rows.find(row => within(row).queryByText('Moderator'))!;
  const dataTransfer = { setData: vi.fn(), effectAllowed: 'none', dropEffect: 'none' };
  fireEvent.dragStart(mint.querySelector('[draggable="true"]')!, { dataTransfer });
  fireEvent.drop(moderator, { dataTransfer });
  const [plan, disabled] = review.mock.calls.at(-1)!;
  expect(disabled).toBe(false);
  expect(plan.orderedIds.slice(original.findIndex(row => row.role.name === 'Moderator')).slice(0, 2)).toEqual(colors.map(role => role.id));
  expect(plan.expected).toEqual(original.map(({ role }) => ({ id: role.id, position: role.position })));
});
