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
    readCounter: vi.fn().mockResolvedValue(null),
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
});
