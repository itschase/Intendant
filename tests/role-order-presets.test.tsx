// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RoleOrderPlan } from '@/components/RoleOrderPlan';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { createRoleOrderPlan, movePlannedRole } from '@/lib/role-order-plan';
import { readRoleOrderPresets, restoreRoleOrder, roleOrderStorageKey } from '@/lib/role-order-presets';

const guild = '100000000000000001';
const account = '100000000000000333';
const key = roleOrderStorageKey(account, guild, true)!;
const read = () => new FixturePreviewAdapter('alder_owner', 'normal').getGuildRoles(guild);
afterEach(() => { cleanup(); localStorage.clear(); });

it('saves a draft, opens it after remount, and leaves Discord preview and apply separate', async () => {
  const inventory = await read();
  const renderApply = vi.fn(() => null);
  const tree = render(<RoleOrderPlan inventory={inventory} presetKey={key} renderApply={renderApply} />);
  fireEvent.click(screen.getByRole('button', { name: 'Move up: Event Crew' }));
  fireEvent.click(screen.getByRole('button', { name: 'Saved orders' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Order name'), { target: { value: 'After cleanup' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save order' }));
  expect(await within(dialog).findByText('Order saved.')).toBeVisible();
  expect(readRoleOrderPresets(localStorage, key)).toHaveLength(1);
  tree.unmount();
  render(<RoleOrderPlan inventory={inventory} presetKey={key} renderApply={renderApply} />);
  expect(screen.queryByRole('list', { name: 'Role rank changes' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Saved orders' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Load order After cleanup' }));
  expect(screen.getByRole('list', { name: 'Role rank changes' })).toHaveTextContent('Event Crew');
  expect(inventory.roles.find(role => role.name === 'Event Crew')?.position).toBe(1);
});

it('pins newly protected roles and refuses stale contents', async () => {
  const current = createRoleOrderPlan(await read())!;
  const event = current.find(row => row.role.name === 'Event Crew')!;
  const draft = movePlannedRole(current, event.role.id, -1);
  const preset = { name: 'Sample', orderedIds: draft.map(row => row.role.id) };
  expect(restoreRoleOrder(current, preset)?.map(row => row.role.id)).toEqual(preset.orderedIds);
  expect(restoreRoleOrder(current.filter(row => row.role.id !== event.role.id), preset)).toBeNull();
  expect(restoreRoleOrder(current.map(row => row.role.id === event.role.id ? { ...row, anchor: 'New limit' } : row), preset)).toBeNull();
  expect(restoreRoleOrder(current, { ...preset, orderedIds: Array(current.length).fill(event.role.id) })).toBeNull();
});

it('scopes presets to account, server and fixture mode and ignores malformed stored entries', () => {
  localStorage.setItem(key, JSON.stringify([
    { name: 'Valid', orderedIds: [guild] }, { name: 'valid', orderedIds: [guild] },
    { name: 'Bad', orderedIds: ['untrusted'] },
  ]));
  expect(readRoleOrderPresets(localStorage, key)).toEqual([{ name: 'Valid', orderedIds: [guild] }]);
  expect(readRoleOrderPresets(localStorage, roleOrderStorageKey(account, guild, false)!)).toEqual([]);
  expect(readRoleOrderPresets(localStorage, roleOrderStorageKey(guild, guild, true)!)).toEqual([]);
  expect(readRoleOrderPresets(localStorage, roleOrderStorageKey(account, account, true)!)).toEqual([]);
});
