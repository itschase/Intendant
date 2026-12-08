// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemberRoleBatch } from '../src/components/MemberRoleBatch';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import type { MemberRoleBatchResult } from '../shared/member-role-batch';
import { parseMemberRoleBatchResult, submitMemberRoleBatch } from '../src/lib/member-role-batch';

const guild = '100000000000000001';
const eventRole = '100000000000000101';
const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
afterEach(cleanup);

async function inputs() {
  const role = (await adapter.getGuildRoles(guild)).roles.find(role => role.id === eventRole)!;
  const members = (await adapter.getGuildMembers(guild)).members.filter(member => !member.isBot).slice(0, 2);
  return { role, members };
}

it('shows a fixture preview without networking or an apply action', async () => {
  const { role, members } = await inputs();
  const submit = vi.fn<typeof submitMemberRoleBatch>();
  render(<MemberRoleBatch guildId={guild} members={members} role={role} fixture submit={submit} onReload={vi.fn()} onBusyChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Preview role change' }));
  expect(await screen.findByText(/Sample preview\. No Discord changes/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /Apply to/ })).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});

it('only applies after confirming the exact preview and locks until reload', async () => {
  const { role, members } = await inputs();
  const onReload = vi.fn();
  const review = '1234567890123.' + 'a'.repeat(64);
  const response: MemberRoleBatchResult = { roleName: role.name, detail: 'Ready', review,
    rows: [{ id: members[0].userId, status: 'ready', detail: 'Has this role.' }, { id: members[1].userId, status: 'unchanged', detail: 'Does not have this role.' }] };
  const submit = vi.fn<typeof submitMemberRoleBatch>().mockResolvedValueOnce(response)
    .mockResolvedValueOnce({ ...response, review: undefined, detail: 'Confirmed', rows: [
      { ...response.rows[0], status: 'applied', detail: 'Role removed.' }, response.rows[1],
    ] });
  render(<MemberRoleBatch guildId={guild} csrfToken="example" members={members} role={role} fixture={false} submit={submit}
    onReload={onReload} onBusyChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove role' }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview role change' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Apply to 1 member' }));
  let dialog = screen.getByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(submit).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Apply to 1 member' }));
  dialog = screen.getByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove reviewed role' }));
  expect(await screen.findByText('Confirmed')).toBeVisible();
  expect(submit).toHaveBeenLastCalledWith(guild, 'example', { mode: 'apply', operation: 'remove', roleId: role.id,
    memberIds: members.map(m => m.userId), review });
  expect(screen.getByRole('button', { name: 'Preview role change' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Reload members' }));
  expect(onReload).toHaveBeenCalledOnce();
});

it('rejects mismatched rows and never exposes an apply token if any member is blocked', () => {
  const plan = { mode: 'preview', roleId: eventRole, memberIds: [guild], operation: 'add' } as const;
  const review = '1234567890123.' + 'a'.repeat(64);
  expect(() => parseMemberRoleBatchResult({ detail: 'Ready', rows: [{ id: eventRole, status: 'ready', detail: 'Ready' }] }, { ...plan, memberIds: [guild] })).toThrow();
  expect(parseMemberRoleBatchResult({ detail: 'Blocked', review, rows: [{ id: guild, status: 'blocked', detail: 'No access' }] }, { ...plan, memberIds: [guild] }).review).toBeUndefined();
});
