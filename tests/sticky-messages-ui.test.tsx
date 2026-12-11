/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StickyMessagesSettings } from '../src/components/StickyMessagesSettings';

const guildId = '140000000000000000', channelId = '140000000000000001';
const lastMessageId = '140000000000000002', previousMessageId = '140000000000000003';
const channels = [{ id: channelId, name: 'notices', type: 'text' as const, canSend: true,
  canEmbed: true, canAttach: true, canManageWebhooks: false }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('loads settings on demand and verifies only the previous Discord receipt without a save', async () => {
  const settings = [ { channelId, content: 'Channel notice', intervalSeconds: 120, enabled: true,
    state: 'cleanup', lastMessageId, previousMessageId } ];
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => Response.json({
    available: true, settings: init ? [{ ...settings[0], state: 'idle', previousMessageId: null }] : settings,
  }));
  vi.stubGlobal('fetch', fetcher);
  render(<StickyMessagesSettings guildId={guildId} csrfToken="fixture" channels={channels} />);
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Manage notices' }));
  fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Notice channel' }), { key: 'Enter' });
  fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Search channels' }), { key: 'Enter' });
  expect(await screen.findByRole('link', { name: 'Open previous notice' }))
    .toHaveAttribute('href', 'https://discord.com/channels/' + guildId + '/' + channelId + '/' + previousMessageId);
  fireEvent.click(screen.getByRole('button', { name: 'Verify removal' }));
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Verify removal' })).not.toBeInTheDocument());
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({ action: 'reconcile', channelId, candidateId: null });
});

it('does not let operators configure notices when this installation has not opted in', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ available: false, settings: [] })));
  render(<StickyMessagesSettings guildId={guildId} csrfToken="fixture" channels={channels} />);
  fireEvent.click(screen.getByRole('button', { name: 'Manage notices' }));
  expect(await screen.findByText('Sticky messages are not enabled on this installation.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save notice' })).not.toBeInTheDocument();
});
