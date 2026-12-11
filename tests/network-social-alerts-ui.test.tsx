// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NetworkSocialDestinationsDialog } from '../src/components/NetworkSocialDestinationsDialog';
import type { IntendantAdapter } from '../src/lib/data-adapter';

afterEach(cleanup);
it('loads only the selected server options and preserves an explicitly paused destination on save', async () => {
  const server = { id: 'target', name: 'Second server', networkOwnerGuildId: 'source' };
  const saved = { guildId: 'target', channelId: 'target-channel', channelName: 'posts', roleIds: ['target-role'], enabled: false };
  const adapter = {
    getNetworkSocialDestinations: vi.fn(async () => ({ servers: [server], destinations: [saved] })),
    getNetworkSocialOptions: vi.fn(async () => ({
      channels: [{ id: 'target-channel', name: 'posts' }], roles: [{ id: 'target-role', name: 'Uploads', colorHex: null, position: 2 }],
    })),
    saveNetworkSocialDestination: vi.fn(async () => saved),
    pauseNetworkSocialDestination: vi.fn(),
  } as unknown as IntendantAdapter;
  render(<NetworkSocialDestinationsDialog guildId="source" ruleId="rule" ruleName="Video alerts" adapter={adapter} onClose={vi.fn()} />);
  const edit = await screen.findByRole('button', { name: 'Edit Second server' });
  expect(adapter.getNetworkSocialOptions).not.toHaveBeenCalled();
  fireEvent.click(edit);
  const toggle = await screen.findByRole('checkbox', { name: 'Enable delivery' });
  expect(toggle).not.toBeChecked();
  expect(adapter.getNetworkSocialOptions).toHaveBeenCalledWith('source', 'rule', 'target');
  fireEvent.click(screen.getByRole('button', { name: 'Save destination' }));
  await waitFor(() => expect(adapter.saveNetworkSocialDestination).toHaveBeenCalledWith('source', 'rule', {
    enabled: false, guildId: 'target', channelId: 'target-channel', roleIds: ['target-role'],
  }));
});
