// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommunityStatsView } from '../src/components/CommunityStatsView';
import { StatisticsChannelsView } from '../src/components/StatisticsChannelsView';
import type { CommunityStatsClient } from '../src/lib/community-stats-client';
import { statsDayMs, type CommunityStatsResponse } from '../shared/community-stats';

const guildId = '100000000000000001';
const anotherGuildId = '100000000000000002';
const date = Date.UTC(2026, 11, 5);
const stats: CommunityStatsResponse = { from: date - statsDayMs, until: date + statsDayMs, collectingSince: null, lastMembershipObservation: null,
  intakeEnabled: false, buckets: [],
  activity: { messages: [{ bucket_start: date, covered_minutes: 60, total: 0 }], voice: [],
    messagesSince: date, voiceSince: null, excludedChannels: [], lastReceivedAt: date },
};
function mockClient(): CommunityStatsClient {
  return {
    read: vi.fn().mockResolvedValue(stats), setEnabled: vi.fn().mockResolvedValue(undefined),
    setExclusions: vi.fn().mockResolvedValue(undefined), purge: vi.fn().mockResolvedValue(undefined),
    scheduleCounter: vi.fn().mockResolvedValue(undefined), readCounters: vi.fn().mockResolvedValue([]), detachCounter: vi.fn().mockResolvedValue(undefined),
    previewCounter: vi.fn(), applyCounter: vi.fn().mockResolvedValue(undefined),
  };
}

afterEach(cleanup);

describe('Stats workspaces', () => {
  it('shows known zero coverage, refreshes after a toggle and resets when a server changes', async () => {
    const client = mockClient();
    const { rerender } = render(<CommunityStatsView guildId={guildId} client={client} />);
    expect(await screen.findByText('60 min observed')).toBeInTheDocument();
    expect(screen.getAllByText('Unobserved').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('switch', { name: 'Collect membership stats' }));
    await waitFor(() => expect(client.setEnabled).toHaveBeenCalledWith(guildId, 'membership', true));
    await waitFor(() => expect(client.read).toHaveBeenCalledTimes(2));
    fireEvent.change(await screen.findByLabelText('Confirm server ID'), { target: { value: guildId } });
    rerender(<CommunityStatsView guildId={anotherGuildId} client={client} />);
    expect(await screen.findByLabelText('Confirm server ID')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Delete statistics' })).toBeDisabled();
    expect(client.read).toHaveBeenLastCalledWith(anotherGuildId, 7);
  });

  it('shows current and proposed names before calling the rename mutation', async () => {
    const client = mockClient();
    const channelId = '300000000000000001';
    vi.mocked(client.previewCounter).mockResolvedValue({ channelId, currentName: 'Old counter',
      proposedName: 'Members (approx.): 10', approximateMembers: 10 });
    render(<StatisticsChannelsView guildId={guildId} client={client} />);
    fireEvent.change(await screen.findByLabelText('Channel ID'), { target: { value: channelId } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview rename' }));
    expect(await screen.findByText('Old counter')).toBeInTheDocument();
    expect(screen.getByText('Members (approx.): 10')).toBeInTheDocument();
    expect(client.applyCounter).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm rename' }));
    expect(await screen.findByRole('status', { name: '' })).toHaveTextContent('Counter saved and renamed.');
    expect(client.applyCounter).toHaveBeenCalledOnce();
  });

  it('lists multiple saved counters and removes a binding without renaming Discord', async () => {
    const client = mockClient();
    const first = '300000000000000001';
    const second = '300000000000000002';
    vi.mocked(client.readCounters).mockResolvedValue([
      { channelId: first, template: 'Total {count}', expectedName: 'Total 10', nextAttemptAt: 0, outcome: 'ready' },
      { channelId: second, template: 'Community {count}', expectedName: 'Community 10', nextAttemptAt: 0, outcome: 'ready' },
    ]);
    render(<StatisticsChannelsView guildId={guildId} client={client} />);
    expect(await screen.findByText('Community 10')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove binding' }));
    expect(await screen.findByText('Counter removed. The Discord channel is unchanged.')).toBeInTheDocument();
    expect(client.detachCounter).toHaveBeenCalledWith(guildId, second);
    expect(client.applyCounter).not.toHaveBeenCalled();
  });

});

it('saves a counter schedule separately from a Discord rename', async () => {
  const client = mockClient();
  const channelId = '170000000000000005';
  vi.mocked(client.readCounters).mockResolvedValue([{ channelId, template: 'Members: {count}', expectedName: 'Members: 123',
    nextAttemptAt: 0, outcome: 'ready', refreshAvailable: false }]);
  render(<StatisticsChannelsView guildId={guildId} client={client} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Automatic refresh' }));
  fireEvent.change(screen.getByLabelText('Refresh interval (minutes)'), { target: { value: '14' } });
  expect(screen.getByRole('button', { name: 'Save schedule' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Refresh interval (minutes)'), { target: { value: '90' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save schedule' }));
  await waitFor(() => expect(client.scheduleCounter).toHaveBeenCalledWith(guildId, channelId, 90));
  expect(await screen.findByText('Refresh schedule saved. No rename was sent.')).toBeInTheDocument();
  expect(client.applyCounter).not.toHaveBeenCalled();
});
