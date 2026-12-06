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
