// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DeliveryDesk } from '../src/components/DeliveryDesk';

const guildId = '100000000000000001';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('does not load on mount, and separates configuration and uncertain attempts from actual receipts', async () => {
  const id = 'pub_11111111-1111-4111-8111-111111111111';
  const publication = { id, channelName: 'updates', channelId: '200000000000000001', threadId: '400000000000000001',
    discordMessageId: '300000000000000001', isTest: true, createdAt: '2026-12-01T00:00:00.000Z' };
  const fetcher = vi.fn().mockResolvedValue(Response.json({
    guildId, announcements: { intakeEnabled: false, dispatchEnabled: false, receiverConfigured: false },
    providers: [{ label: 'Twitch', state: 'connection-unverified' }],
    studio: { scheduleConfigured: false, publications: [
      { ...publication, status: 'ambiguous' }, { ...publication, id: 'invalid', status: 'sent' },
    ] },
  }));
  vi.stubGlobal('fetch', fetcher);
  render(<DeliveryDesk guildId={guildId} fixture={false} />);
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  expect(await screen.findByText('Delivery unconfirmed')).toBeVisible();
  expect(screen.getByText('Connection not verified')).toBeVisible();
  expect(screen.getByText('Scheduled delivery is inactive. Saved schedules do not send.', { exact: false })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Open Discord receipt' })).toHaveAttribute('href', 'https://discord.com/channels/' + guildId + '/400000000000000001/300000000000000001');
  expect(screen.getByRole('link', { name: 'Open Studio Sent' })).toHaveAttribute('href', '/app/servers/' + guildId + '/embeds?studio=sent');
  expect(screen.getByRole('link', { name: 'Find this record in Studio' })).toHaveAttribute('href', '/app/servers/' + guildId + '/embeds?studio=sent#studio-record=' + id);
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0][1].method).toBe('GET');
});

it('does not show data returned for a different server', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ guildId: '100000000000000009', providers: [] })));
  render(<DeliveryDesk guildId={guildId} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Status remains unverified');
  expect(screen.queryByRole('link', { name: 'Open Studio Sent' })).not.toBeInTheDocument();
});
