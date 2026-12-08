// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RoleDisplayBatch } from '@/components/RoleDisplayBatch';
import { FIXTURE_GUILD_ROLES } from '@/fixture/fixture-data';
import { parseDashboardUrl, buildDashboardPath } from '@/lib/routing';
import { readDisplayResult, type DisplayOperation } from '@/lib/role-display-operations';

const inventory = FIXTURE_GUILD_ROLES['100000000000000001'];
const role = inventory.roles.find(item => item.name === 'Moderator')!;
afterEach(cleanup);

function selectAndEdit(value: string) {
  fireEvent.click(screen.getByRole('checkbox', { name: 'Moderator' }));
  fireEvent.change(screen.getByLabelText('Name for Moderator'), { target: { value } });
}

it('only applies a reviewed set of exact role fields after confirmation', async () => {
  const submit = vi.fn().mockResolvedValueOnce({ items: [{ id: role.id, status: 'ready', detail: 'Checked' }] })
    .mockResolvedValueOnce({ items: [{ id: role.id, status: 'ready', detail: 'Checked' }] })
    .mockResolvedValueOnce({ items: [{ id: role.id, status: 'applied', detail: 'Discord accepted the edit' }] });
  const pending = vi.fn();
  render(<RoleDisplayBatch inventory={inventory} fixture={false} csrfToken="mock" onRecheck={() => {}} submit={submit} onApplyPending={pending} />);
  expect(screen.queryByRole('checkbox', { name: 'Community Admin' })).toBeNull();
  expect(screen.queryByRole('checkbox', { name: 'Intendant' })).toBeNull();
  selectAndEdit('Team Moderator');

  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  const ready = await screen.findByRole('button', { name: 'Apply to Discord' });
  expect(submit).toHaveBeenCalledExactlyOnceWith(inventory.guild.id, 'mock', 'preview', [{
    id: role.id, expected: { name: role.name, hoist: role.hoist }, update: { name: 'Team Moderator' },
  }]);
  fireEvent.change(screen.getByLabelText('Name for Moderator'), { target: { value: 'Community Moderator' } });
  expect(ready).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Apply to Discord' }));
  expect(submit).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Apply reviewed changes' }));
  expect(await screen.findByText('Applied: Discord accepted the edit')).toBeVisible();
  expect(submit.mock.calls[2]).toEqual([inventory.guild.id, 'mock', 'apply', submit.mock.calls[1][3]]);
  expect(pending.mock.calls).toEqual([[true], [false]]);
  expect(screen.getByRole('button', { name: 'Preview changes' })).toBeDisabled();
});

it('blocks changes when Discord says a reviewed role moved or changed', async () => {
  const submit = vi.fn().mockResolvedValue({ items: [{ id: role.id, status: 'blocked', detail: 'Role changed since it was loaded.' }] });
  const recheck = vi.fn();
  render(<RoleDisplayBatch inventory={inventory} fixture={false} csrfToken="mock" onRecheck={recheck} submit={submit} />);
  selectAndEdit('Team Moderator');
  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  expect(await screen.findByText(/Role changed since it was loaded/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Apply to Discord' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Recheck role results' }));
  expect(recheck).toHaveBeenCalledOnce();
});

it('keeps demo preview local and does not expose apply', async () => {
  const submit = vi.fn();
  render(<RoleDisplayBatch inventory={inventory} fixture csrfToken={null} onRecheck={() => {}} submit={submit} />);
  selectAndEdit('Team Moderator');
  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  expect(await screen.findByText(/Nothing will change in Discord/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Apply to Discord' })).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});

it('rejects a response for a different role and parses only valid operations views', () => {
  const changes: DisplayOperation[] = [{ id: role.id, expected: { name: role.name, hoist: role.hoist }, update: { hoist: false } }];
  expect(() => readDisplayResult({ items: [{ id: 'different', status: 'ready', detail: 'Ready' }] }, changes)).toThrow('could not verify');
  const url = buildDashboardPath({ guildId: inventory.guild.id, tab: 'server-operations', query: { ops: 'fleet' } });
  const [path, search] = url.split('?');
  expect(parseDashboardUrl(path, '?' + search)).toMatchObject({ tab: 'server-operations', query: { ops: 'fleet' } });
  expect(parseDashboardUrl(path, '?ops=delete')).toMatchObject({ tab: 'server-operations', query: {} });
});
