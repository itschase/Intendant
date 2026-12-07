/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import NetworkConsoleView from '../src/components/NetworkConsoleView';
import type { GuildSummary } from '../shared/types';
import type { NetworkWorkspace } from '../shared/network-console';

const source = '170000000000000010';
const owned = '170000000000000011';
const managed = '170000000000000012';
const pending = '170000000000000013';
const absent = '170000000000000014';
const incoming = '170000000000000015';
const server = (id: string, name: string, authorityReason: GuildSummary['authorityReason'] = 'owner', installationStatus: GuildSummary['installationStatus'] = 'installed') =>
  ({ id, name, authorityReason, installationStatus });
const guilds = [server(source, 'Source guild'), server(owned, 'Owned destination'), server(managed, 'Managed destination', 'administrator'),
  server(pending, 'Pending destination'), server(absent, 'Needs installation', 'owner', 'not_installed'), server(incoming, 'Incoming destination')];
const workspace: NetworkWorkspace = { ownedName: 'Our network', links: [
  { ownerGuildId: source, peerGuildId: pending, networkName: 'Our network', state: 'pending', ownDirectory: false, mutualDirectory: false },
  { ownerGuildId: incoming, peerGuildId: source, networkName: 'Their network', state: 'pending', ownDirectory: false, mutualDirectory: false },
], directories: [] };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function selectServer(search: string) {
  fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Server to connect' }), { key: 'Enter' });
  const list = await screen.findByRole('listbox', { name: 'Servers' });
  const field = screen.getByRole('combobox', { name: 'Search servers' });
  fireEvent.change(field, { target: { value: search } });
  fireEvent.keyDown(field, { key: 'Enter' });
  return list;
}

it('lists verified installed servers, excludes both pending directions and switches to a named owned peer', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json(workspace));
  vi.stubGlobal('fetch', fetcher);
  const onOpenPeer = vi.fn();
  render(<NetworkConsoleView guildId={source} managedGuilds={guilds} csrfToken="fixture" onOpenPeer={onOpenPeer} />);
  expect(await screen.findByRole('heading', { name: 'Pending destination' })).toBeInTheDocument();
  const pendingCard = screen.getByRole('heading', { name: 'Pending destination' }).closest('article')!;
  fireEvent.click(within(pendingCard).getByRole('button', { name: 'Open peer network to approve' }));
  expect(onOpenPeer).toHaveBeenCalledWith(pending);
  expect(screen.getByRole('button', { name: 'Approve connection' })).toBeEnabled();
  expect(screen.queryByRole('textbox', { name: 'Peer server ID' })).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Server to connect' }), { key: 'Enter' });
  expect((await screen.findAllByRole('option')).map(node => node.textContent)).toEqual([
    'Managed destination (Owner approval required)', 'Owned destination (Owner)',
  ]);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('sends an explicit connect for two owned servers and an invite for managed servers', async () => {
  const fetcher = vi.fn(async (_url: string, options?: RequestInit) => {
    if (!options?.method) return Response.json(workspace);
    return Response.json(workspace);
  });
  vi.stubGlobal('fetch', fetcher);
  render(<NetworkConsoleView guildId={source} managedGuilds={guilds} csrfToken="fixture" />);
  await selectServer('owned');
  fireEvent.click(screen.getByRole('button', { name: 'Connect servers' }));
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({ action: 'connect', peerGuildId: owned });
  await vi.waitFor(() => expect(screen.getByRole('combobox', { name: 'Server to connect' })).toBeEnabled());
  await selectServer('managed');
  fireEvent.click(screen.getByRole('button', { name: 'Request connection' }));
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
  expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toEqual({ action: 'invite', peerGuildId: managed });
});

it('makes the install requirement clear and does not fetch or mutate in fixture mode', () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<NetworkConsoleView guildId={source} managedGuilds={[guilds[0],guilds[4]]} csrfToken={null} fixture />);
  expect(screen.getByRole('combobox', { name: 'Server to connect' })).toBeDisabled();
  expect(screen.getByText('Intendant must be installed and verified on another server before you can connect it.')).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it('loads recent role checks only on demand, filters locally, and drops prior results on authority failure', async () => {
  let deny = false;
  const checkedAt = Date.now();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    expect(init?.method ?? 'GET').toBe('GET');
    if (!url.includes('?view=recent-checks')) return Response.json(workspace);
    expect(url).toBe('/api/guilds/' + source + '/network/role-sync?view=recent-checks');
    return deny ? Response.json({}, { status: 403 }) : Response.json({ checkedAt, checks: [
      { startedAt: checkedAt, status: 'uncertain' },
      { startedAt: checkedAt - 1000, status: 'applied' },
    ] });
  });
  vi.stubGlobal('fetch', fetcher);
  Element.prototype.scrollIntoView ??= () => {};
  render(<NetworkConsoleView guildId={source} managedGuilds={guilds} csrfToken="fixture" />);
  const ledger = within(await screen.findByRole('region', { name: 'Recent role checks' }));
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(ledger.getByRole('button', { name: 'Load recent checks' }));
  expect(await ledger.findByText('Check the member in Discord before trying again.')).toBeVisible();
  expect(ledger.getByText('The target role was added or already present.')).toBeVisible();
  fireEvent.keyDown(ledger.getByRole('combobox', { name: 'Filter role checks' }), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: 'Unconfirmed' }), { key: 'Enter' });
  expect(ledger.queryByText('The target role was added or already present.')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
  deny = true;
  fireEvent.click(ledger.getByRole('button', { name: 'Refresh checks' }));
  expect(await ledger.findByRole('alert')).toHaveTextContent('current destination server owner');
  expect(ledger.queryByRole('list')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('checks the selected pair without sending a connection request and clears results on selection change', async () => {
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    expect(init?.method ?? 'GET').toBe('GET');
    return url.includes('?verifyPeer=') ? Response.json({ ready: true, mode: 'connect' }) : Response.json(workspace);
  });
  vi.stubGlobal('fetch', fetcher);
  render(<NetworkConsoleView guildId={source} managedGuilds={guilds} csrfToken="fixture" />);
  await selectServer('owned');
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Check installations' }));
  expect(await screen.findByText('Both installations and your ownership are verified.')).toBeVisible();
  expect(fetcher).toHaveBeenLastCalledWith('/api/guilds/' + source + '/network?verifyPeer=' + owned);
  await selectServer('managed');
  expect(screen.queryByText('Both installations and your ownership are verified.')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
