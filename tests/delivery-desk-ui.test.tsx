// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

const threadId = '400000000000000001';
const channelId = '200000000000000001';
const messageId = '300000000000000001';
const snapshotFor = (guild: string) => ({
  guildId: guild, announcements: null, providers: [], studio: { scheduleConfigured: false, publications: [
    { label: 'uncertain', status: 'ambiguous', destination: threadId, isTest: false, message: messageId },
    { label: 'permission-blocked', status: 'blocked_permissions', destination: null, isTest: false, message: null },
    { label: 'test-receipt', status: 'sent', destination: null, isTest: true, message: messageId },
    { label: 'receipt-missing', status: 'edited', destination: null, isTest: false, message: null },
    { label: 'deleted-attempt', status: 'deleted', destination: null, isTest: false, message: messageId },
  ].map((record, index) => ({
    id: 'pub_11111111-1111-4111-8111-11111111111' + index, channelId, channelName: record.label,
    threadId: record.destination, isTest: record.isTest, discordMessageId: record.message,
    status: record.status, createdAt: '2026-12-01T00:00:00.000Z',
  })) },
});
const triage = () => within(screen.getByRole('region', { name: 'Studio delivery review' }));

it('triages only the loaded attempts, requires verification before resending, and never sends from the review queue', async () => {
  const fetcher = vi.fn(async () => Response.json(snapshotFor(guildId)));
  vi.stubGlobal('fetch', fetcher);
  render(<DeliveryDesk guildId={guildId} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  await screen.findByRole('region', { name: 'Studio delivery review' });
  const summary = triage().getByRole('status');
  expect(summary).toHaveTextContent('Showing 5 of 5 recent attempts');
  fireEvent.click(triage().getByRole('button', { name: 'Verify first 2' }));
  expect(summary).toHaveTextContent('Showing 2 of 5 recent attempts');
  expect(triage().getByText('Do not send again. Check the Discord destination first.')).toBeVisible();
  expect(triage().getAllByRole('link', { name: 'Check Discord destination' })[0]).toHaveAttribute('href', 'https://discord.com/channels/' + guildId + '/' + threadId);
  expect(triage().queryByRole('link', { name: 'Open Discord receipt' })).not.toBeInTheDocument();

  fireEvent.click(triage().getAllByRole('button', { name: 'Mark reviewed here' })[0]);
  expect(summary).toHaveFocus();
  expect(triage().queryByText('#uncertain')).not.toBeInTheDocument();
  fireEvent.click(triage().getByRole('button', { name: 'Reviewed here 1' }));
  expect(triage().getByText('#uncertain')).toBeVisible();
  expect(triage().getByText('Delivery unconfirmed')).toBeVisible();
  fireEvent.click(triage().getByRole('button', { name: 'Undo review mark' }));
  expect(triage().getByText('No recent attempts match these filters.')).toBeVisible();
  fireEvent.click(triage().getByRole('button', { name: 'Clear filters' }));
  expect(summary).toHaveFocus();
  expect(summary).toHaveTextContent('Showing 5 of 5 recent attempts');

  fireEvent.click(triage().getByRole('button', { name: 'Blocked or failed 1' }));
  expect(triage().getByText('Permission blocked')).toBeVisible();
  expect(triage().queryByText('Delivery unconfirmed')).not.toBeInTheDocument();
  fireEvent.click(triage().getByRole('button', { name: 'Test sends' }));
  fireEvent.click(triage().getByRole('button', { name: 'Receipts 1' }));
  expect(triage().getByText('Test receipt')).toBeVisible();
  expect(triage().getByRole('link', { name: 'Open Discord receipt' })).toHaveAttribute('href',
    'https://discord.com/channels/' + guildId + '/' + channelId + '/' + messageId);
  expect(fetcher).toHaveBeenCalledOnce();
});

it('resets local review marks on an explicit refresh and does not keep them across server changes', async () => {
  const otherGuild = '100000000000000002';
  const fetcher = vi.fn<(url: string, options: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json(snapshotFor(guildId)))
    .mockResolvedValueOnce(Response.json(snapshotFor(guildId)))
    .mockResolvedValueOnce(Response.json(snapshotFor(otherGuild)));
  vi.stubGlobal('fetch', fetcher);
  const { rerender } = render(<DeliveryDesk guildId={guildId} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  await screen.findByRole('region', { name: 'Studio delivery review' });
  fireEvent.click(triage().getAllByRole('button', { name: 'Mark reviewed here' })[0]);
  expect(triage().getByRole('button', { name: 'Reviewed here 1' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'Refresh checklist' }));
  expect(await screen.findByRole('button', { name: 'Reviewed here 0' })).toBeVisible();
  fireEvent.click(triage().getAllByRole('button', { name: 'Mark reviewed here' })[0]);
  rerender(<DeliveryDesk guildId={otherGuild} fixture={false} />);
  expect(screen.queryByRole('region', { name: 'Studio delivery review' })).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  expect(await screen.findByRole('button', { name: 'Reviewed here 0' })).toBeVisible();
  expect(fetcher).toHaveBeenLastCalledWith('/api/guilds/' + otherGuild + '/delivery-diagnostics', expect.objectContaining({ method: 'GET' }));
  expect(triage().getByRole('link', { name: 'Open Studio Sent' })).toHaveAttribute('href', '/app/servers/' + otherGuild + '/embeds?studio=sent');
});

it('aborts a previous server check and ignores an eventual response when the operator changes servers', async () => {
  const otherGuild = '100000000000000002';
  let resolveFirst!: (response: Response) => void;
  const fetcher = vi.fn<(url: string, options: RequestInit) => Promise<Response>>()
    .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
    .mockResolvedValueOnce(Response.json(snapshotFor(otherGuild)));
  vi.stubGlobal('fetch', fetcher);
  const { rerender } = render(<DeliveryDesk guildId={guildId} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  const firstSignal = fetcher.mock.calls[0][1].signal;
  rerender(<DeliveryDesk guildId={otherGuild} fixture={false} />);
  expect(firstSignal?.aborted).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  await screen.findByRole('region', { name: 'Studio delivery review' });
  await act(async () => resolveFirst(Response.json(snapshotFor(guildId))));
  expect(triage().getByRole('link', { name: 'Open Studio Sent' })).toHaveAttribute('href', '/app/servers/' + otherGuild + '/embeds?studio=sent');
});
