// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DeliveryDesk } from '../src/components/DeliveryDesk';
import { DELIVERY_CHECK_TIMEOUT_MS } from '../src/lib/delivery-check-snapshot';

const guildId = '100000000000000001';
afterEach(() => { cleanup(); window.localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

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
const noteFirst = (choice = 'Check later') => {
  const row = triage().getAllByText('Add review note')[0];
  fireEvent.click(row);
  fireEvent.click(within(row.parentElement!).getByRole('button', { name: choice }));
};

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

  noteFirst('Found in Discord');
  expect(triage().getByText('#uncertain')).toBeVisible();
  expect(triage().getByText('Operator found a message')).toBeVisible();
  expect(triage().queryByRole('link', { name: 'Open Discord receipt' })).not.toBeInTheDocument();
  fireEvent.click(triage().getByRole('button', { name: 'Notes on this check 1' }));
  expect(triage().getByText('#uncertain')).toBeVisible();
  expect(triage().getByText('Delivery unconfirmed')).toBeVisible();
  fireEvent.click(triage().getByRole('button', { name: 'Remove note' }));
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

it('keeps this visit’s temporary observation across refresh but not across servers', async () => {
  const otherGuild = '100000000000000002';
  const fetcher = vi.fn<(url: string, options: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json(snapshotFor(guildId)))
    .mockResolvedValueOnce(Response.json(snapshotFor(guildId)))
    .mockResolvedValueOnce(Response.json(snapshotFor(otherGuild)));
  vi.stubGlobal('fetch', fetcher);
  const { rerender } = render(<DeliveryDesk guildId={guildId} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  await screen.findByRole('region', { name: 'Studio delivery review' });
  noteFirst();
  expect(triage().getByRole('button', { name: 'Notes on this check 1' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'Refresh checklist' }));
  expect(await screen.findByText('No Studio changes in the recent window since the previous check.')).toBeVisible();
  expect(triage().getByRole('button', { name: 'Notes on this check 1' })).toBeVisible();
  rerender(<DeliveryDesk guildId={otherGuild} fixture={false} />);
  expect(screen.queryByRole('region', { name: 'Studio delivery review' })).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  expect(await screen.findByRole('button', { name: 'Notes on this check 0' })).toBeVisible();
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

it('restores only this account and server’s notes after reload, without treating a note as a receipt', async () => {
  const accountId = '100000000000000010';
  const otherAccountId = '100000000000000011';
  const fetcher = vi.fn(async () => Response.json(snapshotFor(guildId)));
  vi.stubGlobal('fetch', fetcher);
  const first = render(<DeliveryDesk guildId={guildId} accountId={accountId} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  await screen.findByRole('region', { name: 'Studio delivery review' });
  noteFirst('Found in Discord');
  expect(fetcher).toHaveBeenCalledOnce();
  first.unmount();

  const second = render(<DeliveryDesk guildId={guildId} accountId={accountId} fixture={false} />);
  expect(fetcher).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  expect(await screen.findByText('Operator found a message')).toBeVisible();
  fireEvent.click(triage().getByRole('button', { name: 'Verify first 2' }));
  expect(triage().getByText('Operator found a message')).toBeVisible();
  expect(triage().getByText('Delivery unconfirmed')).toBeVisible();
  expect(triage().queryByRole('link', { name: 'Open Discord receipt' })).not.toBeInTheDocument();
  second.rerender(<DeliveryDesk guildId={guildId} accountId={otherAccountId} fixture={false} />);
  expect(screen.queryByText('Operator found a message')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  expect(await screen.findByRole('button', { name: 'Notes on this check 0' })).toBeVisible();
  expect(screen.queryByText('Operator found a message')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('retains notes outside the recent window but does not apply a previous observation to changed evidence', async () => {
  const accountId = '100000000000000010';
  const first = snapshotFor(guildId);
  const changed = snapshotFor(guildId);
  changed.studio.publications[0].status = 'pending';
  const newer = snapshotFor(guildId);
  newer.studio.publications = newer.studio.publications.slice(1);
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json(first))
    .mockResolvedValueOnce(Response.json(changed))
    .mockResolvedValueOnce(Response.json(newer));
  vi.stubGlobal('fetch', fetcher);
  render(<DeliveryDesk guildId={guildId} accountId={accountId} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  await screen.findByRole('region', { name: 'Studio delivery review' });
  noteFirst('No message found');
  expect(triage().getByText('Operator did not find a message')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh checklist' }));
  expect(await screen.findByText('Recorded outcome changed')).toBeVisible();
  expect(triage().queryByText('Operator did not find a message')).not.toBeInTheDocument();
  expect(triage().getByRole('button', { name: 'Verify first 2' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh checklist' }));
  fireEvent.click(await screen.findByText('Older investigations (1)'));
  expect(triage().getByRole('link', { name: 'Open exact Studio record' })).toHaveAttribute('href',
    '/app/servers/' + guildId + '/embeds?studio=sent#studio-record=' + first.studio.publications[0].id);
  expect(triage().getByText(/Current delivery outcomes are not checked/)).toBeVisible();
  fireEvent.click(triage().getByRole('button', { name: 'Remove note' }));
  expect(triage().queryByText('Older investigations (1)')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('preserves investigation filters on refresh and distinguishes changed, newly observed, and older records', async () => {
  const next = snapshotFor(guildId);
  next.studio.publications[0].status = 'sent';
  const older = next.studio.publications.pop()!;
  next.studio.publications.push({ ...older, id: 'pub_11111111-1111-4111-8111-111111111116',
    channelName: 'new-to-window', status: 'failed', discordMessageId: null });
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json(snapshotFor(guildId)))
    .mockResolvedValueOnce(Response.json(next));
  vi.stubGlobal('fetch', fetcher);
  render(<DeliveryDesk guildId={guildId} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  await screen.findByRole('region', { name: 'Studio delivery review' });
  expect(screen.queryByText(/Studio changes since/)).not.toBeInTheDocument();
  fireEvent.click(triage().getByRole('button', { name: 'Verify first 2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh checklist' }));
  expect(triage().getByText('#uncertain')).toBeVisible();
  fireEvent.click(await screen.findByText('Studio changes since the previous check (3)'));
  const changes = within(screen.getByRole('list', { name: 'Changes in recent Studio records' }));
  expect(changes.getByText('Unconfirmed → Recorded as sent')).toBeVisible();
  expect(changes.getByText('New to this check: Failed')).toBeVisible();
  expect(changes.getByText('Outside the recent window')).toBeVisible();
  expect(changes.getAllByRole('link', { name: 'Inspect Studio record' })[2]).toHaveAttribute('href',
    '/app/servers/' + guildId + '/embeds?studio=sent#studio-record=' + older.id);
  expect(screen.getByText(/does not mean Discord deleted it/)).toBeVisible();
  expect(triage().getByRole('button', { name: 'Verify first 1' })).toHaveAttribute('aria-pressed', 'true');
  expect(triage().queryByText('#uncertain')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('clears private results on lost access but labels the previous same-server result during transient failure', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json(snapshotFor(guildId)))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal('fetch', fetcher);
  render(<DeliveryDesk guildId={guildId} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  await screen.findByRole('region', { name: 'Studio delivery review' });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh checklist' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not refresh. Showing the previous check.');
  expect(screen.getByText(/Last checked/)).toBeVisible();
  expect(triage().getByText('#uncertain')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh checklist' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Server access could not be verified.');
  expect(screen.queryByRole('region', { name: 'Studio delivery review' })).not.toBeInTheDocument();
  expect(screen.queryByText(/Last checked/)).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('times out an unresponsive check, allows another explicit check, and ignores the late response', async () => {
  vi.useFakeTimers();
  let resume!: (response: Response) => void;
  const late = snapshotFor(guildId);
  late.studio.publications[0].channelName = 'late-attempt';
  const fetcher = vi.fn<(url: string, options: RequestInit) => Promise<Response>>()
    .mockImplementationOnce(() => new Promise(resolve => { resume = resolve; }))
    .mockResolvedValueOnce(Response.json(snapshotFor(guildId)));
  vi.stubGlobal('fetch', fetcher);
  render(<DeliveryDesk guildId={guildId} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' }));
  expect(screen.getByRole('button', { name: 'Loading delivery checks.' })).toBeDisabled();
  act(() => { vi.advanceTimersByTime(DELIVERY_CHECK_TIMEOUT_MS); });
  expect(fetcher.mock.calls[0][1].signal?.aborted).toBe(true);
  expect(screen.getByRole('alert')).toHaveTextContent('Delivery check timed out. Try again.');
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Load delivery checklist' })); });
  expect(triage().getByText('#uncertain')).toBeVisible();
  await act(async () => { resume(Response.json(late)); });
  expect(triage().queryByText('#late-attempt')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
