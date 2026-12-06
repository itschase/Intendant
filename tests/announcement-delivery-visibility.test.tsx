// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

const guildId = '100000000000000001';
const channelId = '100000000000000002';
const ready = {
  eventRules: [],
  recentDeliveries: [],
  receiverConfigured: true,
  receiverMode: 'managed',
  intakeEnabled: true,
  dispatchEnabled: true,
  gatewayStatus: { ready: true, reason: 'ready' },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

async function open(workspace: unknown) {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const resources = await adapter.getEmbedsWorkspace(guildId);
  Object.defineProperty(adapter, 'mode', { value: 'live' });
  let current = workspace;
  const fetcher = vi.fn(async (input: string) => {
    if (input.endsWith('?resources=1')) return Response.json(resources);
    return current instanceof Response ? current : Response.json(current);
  });
  vi.stubGlobal('fetch', fetcher);
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner />);
  const readiness = within(await screen.findByRole('region', { name: 'Delivery readiness' }));
  return { readiness, setWorkspace: (next: unknown) => { current = next; }, fetcher };
}

it('distinguishes a connected managed Gateway from delivery not enabled for this server', async () => {
  const { readiness } = await open({ ...ready, dispatchEnabled: false, dispatchBlockReason: 'outside_managed_guild' });
  expect(readiness.getByText('Delivery paused')).toBeInTheDocument();
  expect(readiness.getByText('Managed')).toBeInTheDocument();
  expect(readiness.getByText('Connected')).toBeInTheDocument();
  expect(readiness.getByText('Not enabled for this server')).toBeInTheDocument();
  expect(readiness.getByText(/Saving or previewing does not send a message/)).toBeInTheDocument();
});

it('does not claim a configured external receiver is connected', async () => {
  const { readiness } = await open({ ...ready, receiverMode: 'external', gatewayStatus: undefined });
  expect(readiness.getByText('Delivery connection not confirmed')).toBeInTheDocument();
  expect(readiness.getByText('External')).toBeInTheDocument();
  expect(readiness.getByText('Not verified')).toBeInTheDocument();
  expect(readiness.getByText(/Intendant does not verify the external receiver/)).toBeInTheDocument();
});

it('refreshes delivery status without posting or overwriting a draft, then labels a failed check as stale', async () => {
  const { readiness, setWorkspace, fetcher } = await open(ready);
  expect(readiness.getByText('Delivery infrastructure ready')).toBeInTheDocument();
  const draft = screen.getByRole('textbox', { name: /Message text/i });
  fireEvent.change(draft, { target: { value: 'Still editing {member.name}' } });
  fireEvent.click(screen.getByRole('switch', { name: 'Welcome announcement' }));
  expect(screen.getByText(/Saved rule: Not created/)).toBeInTheDocument();

  setWorkspace({ ...ready, gatewayStatus: { ready: false, reason: 'socket_close_4014' } });
  const refresh = readiness.getByRole('button', { name: 'Refresh delivery status' });
  fireEvent.click(refresh);
  expect(await readiness.findByText('Intent rejected')).toBeInTheDocument();
  expect(readiness.getByText(/Server Members Intent/)).toBeInTheDocument();
  expect(draft).toHaveValue('Still editing {member.name}');
  expect(screen.getByRole('switch', { name: 'Welcome announcement' })).toBeChecked();

  setWorkspace(Response.json({ error: 'Status unavailable' }, { status: 503 }));
  fireEvent.click(refresh);
  expect(await readiness.findByText('Readiness check failed')).toBeInTheDocument();
  expect(readiness.getByText(/Showing the last successful check/)).toBeInTheDocument();
  expect(fetcher.mock.calls.every(([url]) => url.includes('/announcements?'))).toBe(true);
});

it('distinguishes pending, interrupted, and sent receipts and links only the sent message', async () => {
  const basic = { channel_id: channelId, error_code: null, discord_message_id: null, queued_at: 10 };
  await open({
    ...ready,
    recentDeliveries: [
      { ...basic, rule_id: 'announcement-join', event_key: 'one', status: 'pending' },
      { ...basic, rule_id: 'announcement-leave', event_key: 'two', status: 'ambiguous', error_code: 'SEND_INTERRUPTED', discord_message_id: '100000000000000003', attempted_at: 20, attempt_count: 2 },
      { ...basic, rule_id: 'announcement-boost', event_key: 'three', status: 'sent', discord_message_id: '100000000000000004', attempted_at: 30, attempt_count: 1 },
      { ...basic, rule_id: 'announcement-ban', event_key: 'four', status: 'sent', discord_message_id: 'invalid' },
    ],
  });
  const panel = screen.getByText('Delivery history').closest('details')!;
  panel.open = true;
  const history = within(panel);
  expect(history.getByText(/Welcome.*Queued/i)).toBeInTheDocument();
  expect(history.getByText(/Goodbye.*Outcome unknown/i)).toBeInTheDocument();
  expect(history.getByText(/Last attempt.*2 attempts/i)).toBeInTheDocument();
  expect(history.getByText(/Boost.*Sent/i)).toBeInTheDocument();
  expect(history.getByText(/Ban.*Receipt not verified/i)).toBeInTheDocument();
  expect(history.getByRole('link', { name: 'Open Discord message' })).toHaveAttribute('href', 'https://discord.com/channels/'+guildId+'/'+channelId+'/100000000000000004');
});

it('labels the actual fixture as non-posting rather than a live readiness check', async () => {
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator', 'normal')} owner />);
  const readiness = within(await screen.findByRole('region', { name: 'Delivery readiness' }));
  expect(readiness.getByText('Preview fixture')).toBeInTheDocument();
  expect(readiness.getByText('Settings and previews here cannot send Discord messages.')).toBeInTheDocument();
  expect(readiness.queryByRole('button', { name: 'Refresh delivery status' })).not.toBeInTheDocument();
});
