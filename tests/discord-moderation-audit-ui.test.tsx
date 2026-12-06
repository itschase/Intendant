// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActivityView } from '@/components/ActivityView';
import { FIXTURE_DISCORD_AUDIT_LOGS, FIXTURE_GUILD_DETAILS, FIXTURE_GUILDS } from '@/fixture/fixture-data';
import type { DiscordNativeAuditEntry } from '../shared/types';

afterEach(cleanup);

const alder = FIXTURE_GUILD_DETAILS[FIXTURE_GUILDS[0].id];
const birch = FIXTURE_GUILD_DETAILS[FIXTURE_GUILDS[1].id];
const alderAudit = FIXTURE_DISCORD_AUDIT_LOGS[alder.guild.id];
const birchAudit = FIXTURE_DISCORD_AUDIT_LOGS[birch.guild.id];
const entry = (actionType: number, actionLabel: string, fields: Partial<DiscordNativeAuditEntry> = {}): DiscordNativeAuditEntry => ({
  ...alderAudit.entries[0],
  id: String(actionType),
  actionType,
  actionLabel,
  ...fields,
});
const mixed = {
  ...alderAudit,
  entries: [
    entry(20, 'Member kicked', { targetId: '800000000000000020', reason: 'Synthetic kick reason' }),
    entry(22, 'Member banned'),
    entry(23, 'Member unbanned', { targetId: null, reason: null }),
    entry(24, 'Member updated'),
    entry(31, 'Role updated', { reason: 'Synthetic non-moderation note' }),
  ],
};
const props = { detail: alder, isFixture: true, source: 'discord' as const, discordAudit: mixed, onSelectAudit: vi.fn() };
const search = () => screen.getByRole('searchbox', { name: /filter discord audit by action, actor, target id, or reason/i });
const action = (name: string) => screen.queryAllByText(name, { exact: true });

describe('Discord native audit moderation', () => {
  it('shows only Discord kick, ban and unban events when filtered; target and reason stay independently visible', () => {
    const refresh = vi.fn();
    render(<ActivityView {...props} onRefreshDiscordAudit={refresh} />);
    expect(action('Role updated').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Moderation' }));
    expect(screen.getByRole('button', { name: 'Moderation' })).toHaveAttribute('aria-pressed', 'true');
    expect(action('Member kicked').length).toBeGreaterThan(0);
    expect(action('Member banned').length).toBeGreaterThan(0);
    expect(action('Member unbanned').length).toBeGreaterThan(0);
    expect(action('Member updated')).toHaveLength(0);
    expect(action('Role updated')).toHaveLength(0);
    expect(screen.getAllByText(/800000000000000020/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Synthetic kick reason/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/No reason logged/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/No target ID logged/).length).toBeGreaterThan(0);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('searches by target ID locally and separates no matches from an empty or unavailable log', () => {
    const onSearchChange = vi.fn();
    const { rerender } = render(<ActivityView {...props} onSearchChange={onSearchChange} />);
    fireEvent.change(search(), { target: { value: '800000000000000020' } });
    expect(action('Member kicked').length).toBeGreaterThan(0);
    expect(action('Member banned')).toHaveLength(0);
    expect(onSearchChange).not.toHaveBeenCalled();
    fireEvent.change(search(), { target: { value: 'not in the audit batch' } });
    expect(screen.getByText('No matching Discord audit entries')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Discord filters' }));
    expect(search()).toHaveValue('');
    expect(action('Member banned').length).toBeGreaterThan(0);

    rerender(<ActivityView {...props} discordAudit={{ ...mixed, entries: [] }} />);
    expect(screen.getByText('No native Discord audit entries')).toBeInTheDocument();
    rerender(<ActivityView {...props} discordAudit={{ ...mixed, entries: [], status: 'unavailable' }} />);
    expect(screen.getByText('Discord native audit log not available')).toBeInTheDocument();
    expect(screen.queryByText('No native Discord audit entries')).not.toBeInTheDocument();
  });

  it('discards a mismatched guild response immediately and clears the previous guild’s search and filter', () => {
    const { rerender } = render(<ActivityView {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Moderation' }));
    fireEvent.change(search(), { target: { value: 'synthetic kick reason' } });
    rerender(<ActivityView {...props} detail={birch} />);
    expect(action('Member kicked')).toHaveLength(0);
    expect(search()).toHaveValue('');
    rerender(<ActivityView {...props} detail={birch} discordAudit={birchAudit} />);
    expect(screen.getByText('Missing permissions')).toBeInTheDocument();
    expect(action('Member kicked')).toHaveLength(0);
    rerender(<ActivityView {...props} detail={birch} discordAudit={{ ...birchAudit, status: 'available' }} />);
    expect(screen.getByRole('button', { name: 'Moderation' })).toHaveAttribute('aria-pressed', 'false');
  });
});
