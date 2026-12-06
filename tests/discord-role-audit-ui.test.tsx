// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActivityView } from '@/components/ActivityView';
import { FIXTURE_DISCORD_AUDIT_LOGS, FIXTURE_GUILD_DETAILS, FIXTURE_GUILDS } from '@/fixture/fixture-data';
import type { DiscordNativeAuditEntry } from '../shared/types';

afterEach(cleanup);

const alder = FIXTURE_GUILD_DETAILS[FIXTURE_GUILDS[0].id];
const birch = FIXTURE_GUILD_DETAILS[FIXTURE_GUILDS[1].id];
const alderAudit = FIXTURE_DISCORD_AUDIT_LOGS[alder.guild.id];
const included = [
  [13, 'Channel overwrite added'],
  [14, 'Channel overwrite updated'],
  [15, 'Channel overwrite removed'],
  [25, 'Member roles updated'],
  [30, 'Role created'],
  [31, 'Role updated'],
  [32, 'Role deleted'],
] as const;
const excluded = [
  [10, 'Channel created'],
  [11, 'Channel updated'],
  [12, 'Channel deleted'],
  [22, 'Member banned'],
  [24, 'Member updated'],
  [33, 'Role reordered'],
] as const;

function mockEntry([actionType, actionLabel]: readonly [number, string]): DiscordNativeAuditEntry {
  return {
    ...alderAudit.entries[0],
    id: String(actionType),
    actionType,
    actionLabel,
    targetId: String(100000 + actionType),
    reason: null,
  };
}

const mixed = { ...alderAudit, entries: [...included, ...excluded].map(mockEntry) };
const props = { detail: alder, isFixture: false, source: 'discord' as const, discordAudit: mixed, onSelectAudit: vi.fn() };
const filters = () => within(screen.getByRole('group', { name: 'Filter Discord audit by action' }));
const roles = () => filters().getByRole('button', { name: 'Roles & channels' });
const search = () => screen.getByRole('searchbox', { name: /filter discord audit by action, actor, target id, or reason/i });

describe('Discord native audit roles and channels', () => {
  it('filters only documented role and overwrite action types without a new fetch', () => {
    const refresh = vi.fn();
    render(<ActivityView {...props} onRefreshDiscordAudit={refresh} />);
    expect(filters().getByRole('button', { name: 'All actions' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(roles());
    expect(roles()).toHaveAttribute('aria-pressed', 'true');
    for (const [, label] of included) expect(screen.getByText(label, { exact: true })).toBeInTheDocument();
    for (const [, label] of excluded) expect(screen.queryByText(label, { exact: true })).not.toBeInTheDocument();
    fireEvent.click(filters().getByRole('button', { name: 'Moderation' }));
    expect(screen.getByText('Member banned', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('Role created', { exact: true })).not.toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('combines with local target search and clears stale filter, entries, and query on server change', () => {
    const onSearchChange = vi.fn();
    const { rerender } = render(<ActivityView {...props} onSearchChange={onSearchChange} />);
    fireEvent.click(roles());
    fireEvent.change(search(), { target: { value: '100031' } });
    expect(screen.getByText('Role updated', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('Role created', { exact: true })).not.toBeInTheDocument();
    fireEvent.change(search(), { target: { value: '100022' } });
    expect(screen.getByText('No matching Discord audit entries')).toBeInTheDocument();
    expect(onSearchChange).not.toHaveBeenCalled();

    rerender(<ActivityView {...props} detail={birch} />);
    expect(screen.getByText('Discord native audit log not available')).toBeInTheDocument();
    expect(screen.queryByText('No matching Discord audit entries')).not.toBeInTheDocument();
    expect(search()).toHaveValue('');
    const allowedBirch = { ...mixed, guildId: birch.guild.id };
    rerender(<ActivityView {...props} detail={birch} discordAudit={allowedBirch} />);
    expect(filters().getByRole('button', { name: 'All actions' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Exact Discord audit actor and target filters', () => {
  const entries = [
    { ...mockEntry(included[5]), id: 'role-change', actorUserId: '1100', actorLabel: 'Alex', targetId: '2200' },
    { ...mockEntry(included[4]), id: 'role-created', actorUserId: '1100', actorLabel: 'Alex', targetId: '22001' },
    { ...mockEntry(included[6]), id: 'role-deleted', actorUserId: '11001', actorLabel: 'Alex', targetId: '2200' },
    { ...mockEntry(included[1]), id: 'overwrite', actorUserId: null, actorLabel: 'Unknown', targetId: null },
  ];
  const audit = { ...alderAudit, entries };
  const row = (label: string) => within(screen.getByText(label, { exact: true }).closest('tr')!);
  const filterActor = () => row('Role updated').getByRole('button', { name: 'Filter to actor ID 1100' });
  const filterTarget = () => row('Role updated').getByRole('button', { name: 'Filter to target ID 2200' });

  it('combines exact IDs, not similar IDs or matching display names, without requesting data', () => {
    const refresh = vi.fn();
    const routedSearch = vi.fn();
    render(<ActivityView {...props} discordAudit={audit} onRefreshDiscordAudit={refresh} onSearchChange={routedSearch} />);
    expect(row('Channel overwrite updated').queryByRole('button')).not.toBeInTheDocument();

    fireEvent.click(filterActor());
    expect(filterActor()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Role created', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('Role deleted', { exact: true })).not.toBeInTheDocument();

    fireEvent.click(filterTarget());
    expect(screen.queryByText('Role created', { exact: true })).not.toBeInTheDocument();
    expect(filterTarget()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Clear actor ID filter 1100' }));
    expect(screen.getByText('Role deleted', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('Role created', { exact: true })).not.toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    expect(routedSearch).not.toHaveBeenCalled();
  });

  it('supports category and local search, clearing filters and resetting on server switch', () => {
    const { rerender } = render(<ActivityView {...props} discordAudit={audit} />);
    fireEvent.click(roles());
    fireEvent.click(filterTarget());
    fireEvent.change(search(), { target: { value: 'no matching content' } });
    expect(screen.getByText('No matching Discord audit entries')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Discord filters' }));
    expect(screen.getByText('Role created', { exact: true })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Exact Discord audit filters' })).not.toBeInTheDocument();

    fireEvent.click(filterActor());
    rerender(<ActivityView {...props} discordAudit={{ ...audit, status: 'missing_permissions' }} />);
    expect(screen.queryByRole('group', { name: 'Exact Discord audit filters' })).not.toBeInTheDocument();
    expect(screen.queryByText('Role updated', { exact: true })).not.toBeInTheDocument();
    rerender(<ActivityView {...props} detail={birch} discordAudit={audit} />);
    rerender(<ActivityView {...props} detail={birch} discordAudit={{ ...audit, guildId: birch.guild.id }} />);
    expect(screen.queryByRole('group', { name: 'Exact Discord audit filters' })).not.toBeInTheDocument();
    expect(screen.getByText('Role deleted', { exact: true })).toBeInTheDocument();
  });
});

it('shows named historical permission changes only on the matching, authorized role update', () => {
  const delta = { granted: ['Manage Threads'], removed: ['Manage Messages'], otherBitsChanged: true };
  const audit = { ...mixed, entries: [
    { ...mockEntry(included[5]), rolePermissionDelta: delta },
    { ...mockEntry(included[3]), rolePermissionDelta: delta },
  ] };
  const { rerender } = render(<ActivityView {...props} discordAudit={audit} />);
  const roleRow = within(screen.getByText('Role updated', { exact: true }).closest('tr')!);
  expect(roleRow.getByText('Granted: Manage Threads')).toBeInTheDocument();
  expect(roleRow.getByText('Removed: Manage Messages')).toBeInTheDocument();
  expect(roleRow.getByText('Unlisted permission flags changed.')).toBeInTheDocument();
  expect(roleRow.getByText(/not current or effective access/)).toBeInTheDocument();
  expect(screen.getAllByText('Direct role permission changes')).toHaveLength(1);
  rerender(<ActivityView {...props} detail={birch} discordAudit={audit} />);
  expect(screen.queryByText('Direct role permission changes')).not.toBeInTheDocument();
  rerender(<ActivityView {...props} discordAudit={{ ...audit, status: 'missing_permissions' }} />);
  expect(screen.queryByText('Direct role permission changes')).not.toBeInTheDocument();
});
