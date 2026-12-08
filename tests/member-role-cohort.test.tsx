// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MembersView } from '../src/components/MembersView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { cohortRoles, MAX_COHORT_MEMBERS, planCohortRole, selectCohortMembers, summarizeCohortRoles } from '../src/lib/member-role-cohort';
import type { GuildMembersResponse, GuildRolesResponse } from '../shared/types';

const alder = '100000000000000001';
const birch = '200000000000000002';
const eventRole = '100000000000000101';
const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
const noop = () => {};
beforeEach(() => { HTMLElement.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function view(roster: GuildMembersResponse, check?: () => Promise<GuildRolesResponse>): ComponentProps<typeof MembersView> {
  return {
    guildId: roster.guild.id, guildName: roster.guild.name, membersData: roster,
    loading: false, error: null, isFixture: true, searchQuery: '', typeFilter: 'all', roleFilter: '',
    page: 1, selectedMemberId: null, onSearchChange: noop, onTypeFilterChange: noop, onRoleFilterChange: noop,
    onPageChange: noop, onSelectMember: noop, onRefresh: noop, onExplainChannelAccess: vi.fn(),
    onLoadRoleInventory: check,
  };
}

describe('member role cohort', () => {
  it('filters current inventory to ordinary manageable roles, excluding unknown bits and elevated overwrites', async () => {
    const observed = await adapter.getGuildRoles(alder);
    const normal = observed.roles.find(role => role.id === eventRole)!;
    const fixture = {
      ...observed,
      roles: [
        ...observed.roles,
        { ...normal, id: 'unknown-bit', rawPermissions: String(1n << 60n) },
        { ...normal, id: 'channel-moderator', channelOverwrites: [{ ...normal.channelOverwrites[0], allowedLabels: ['Manage Messages'] }] },
        { ...normal, id: 'managed-role', managed: true },
        { ...normal, id: 'unknown-position', hierarchyRelation: 'unknown' as const },
      ],
    };
    const selected = cohortRoles(fixture, alder);
    expect(selected?.map(role => role.id)).toEqual([eventRole]);
    expect(cohortRoles(fixture, birch)).toBeNull();
    expect(cohortRoles({ ...fixture, lastSuccessfulCheckAt: 'old' }, alder)).toBeNull();
    expect(cohortRoles({ ...fixture, userAuthority: { ...fixture.userAuthority, authorized: false } }, alder)).toBeNull();
  });

  it('deduplicates coverage, enforces a cap, and never includes unselected or screening-pending members', async () => {
    const roster = await adapter.getGuildMembers(alder);
    const seed = roster.members[0];
    const people = Array.from({ length: 42 }, (_, index) => ({
      ...seed, userId: '' + index, pending: index === 0, isBot: index === 1,
      roleIds: index % 2 === 0 ? [eventRole, eventRole] : [],
    }));
    const selected = selectCohortMembers(people, ['2', '2', ...people.map(person => person.userId).slice(2)]);
    expect(selected).toHaveLength(MAX_COHORT_MEMBERS);
    expect(selected.every(person => !person.pending && !person.isBot)).toBe(true);
    expect(summarizeCohortRoles(selected)).toMatchObject([{ id: eventRole, count: 15 }]);
    expect(planCohortRole(selected, eventRole).assigned).toHaveLength(15);
    expect(planCohortRole(selected, eventRole).missing).toHaveLength(15);
  });

  it('runs only explicit checks and shows the exact selected cohort, then clears on refresh and guild change', async () => {
    const roster = structuredClone(await adapter.getGuildMembers(alder));
    roster.members[0].roleIds.push(eventRole);
    roster.members[0].roles.push({ id: eventRole, name: 'Event Crew', colorHex: null, position: 1 });
    roster.hasMore = true;
    const check = vi.fn(() => adapter.getGuildRoles(alder));
    const props = view(roster, check);
    const tree = render(<MembersView {...props} />);
    fireEvent.click(screen.getByText('Role coverage for selected members'));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select @alder_owner' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select @operator_example' }));
    expect(screen.queryByRole('checkbox', { name: 'Select @intendant' })).toBeNull();
    expect(screen.getByText('2 selected')).toBeVisible();
    expect(screen.getByText(/More members are not loaded/)).toBeVisible();
    expect(check).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Check roles' }));
    const role = await screen.findByRole('combobox', { name: 'Role to review' });
    fireEvent.keyDown(role, { key: 'ArrowDown' });
    expect(screen.queryByRole('option', { name: 'Moderator' })).toBeNull();
    fireEvent.click(await screen.findByRole('option', { name: 'Event Crew' }));
    const results = screen.getByRole('region', { name: 'Role coverage result' });
    expect(results).toHaveTextContent('Already have role (1)');
    expect(within(results).getByText(/@alder_owner/)).toBeVisible();
    expect(results).toHaveTextContent('Missing role (1)');
    expect(within(results).getByText(/@operator_example/)).toBeVisible();
    expect(results).toHaveTextContent('No changes are made by this comparison.');
    expect(check).toHaveBeenCalledTimes(1);
    tree.rerender(<MembersView {...props} loading />);
    expect(screen.queryByRole('region', { name: 'Role coverage result' })).toBeNull();
    const second = await adapter.getGuildMembers(birch);
    tree.rerender(<MembersView {...view(second, check)} />);
    fireEvent.click(screen.getByText('Role coverage for selected members'));
    expect(await screen.findByText('0 selected')).toBeVisible();
    expect(screen.queryByRole('checkbox', { name: 'Select @alder_owner' })).toBeNull();
  });

  it('honors Discord throttling without a retry call before the cooldown', async () => {
    const roster = await adapter.getGuildMembers(alder);
    const check = vi.fn(async () => ({
      ...await adapter.getGuildRoles(alder), rateLimited: true, retryAfterSeconds: 45,
    }));
    render(<MembersView {...view(roster, check)} />);
    fireEvent.click(screen.getByText('Role coverage for selected members'));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select @alder_owner' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check roles' }));
    expect(await screen.findByText('Discord asked us to wait. Try again in 45 seconds.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Check roles' }));
    expect(check).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('combobox', { name: 'Role to review' })).toBeNull();
  });
});

it('selects missing eligible members directly from the loaded page without selecting anyone first', async () => {
  const roster = structuredClone(await adapter.getGuildMembers(alder));
  roster.members[0].roleIds.push(eventRole);
  render(<MembersView {...view(roster, () => adapter.getGuildRoles(alder))} />);
  fireEvent.click(screen.getByText('Role coverage for selected members'));
  expect(await screen.findByText('0 selected')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Check roles' }));
  fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Role to review' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Event Crew' }));
  fireEvent.click(screen.getByRole('button', { name: 'Select missing on this page' }));
  expect(screen.getByRole('checkbox', { name: 'Select @alder_owner' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Select @operator_example' })).toBeChecked();
  expect(screen.getByRole('button', { name: 'Preview role change' })).toBeEnabled();
});
