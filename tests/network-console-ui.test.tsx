/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import NetworkConsoleView from '../src/components/NetworkConsoleView';
import { NetworkRoleHistoryView } from '../src/components/NetworkRoleHistoryView';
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

it('lists verified installed servers and offers one direct action on each dual-admin pending request', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json(workspace));
  vi.stubGlobal('fetch', fetcher);
  const onOpenPeer = vi.fn();
  render(<NetworkConsoleView guildId={source} managedGuilds={guilds} csrfToken="fixture" onOpenPeer={onOpenPeer} />);
  expect(await screen.findByRole('heading', { name: 'Pending destination' })).toBeInTheDocument();
  const pendingCard = screen.getByRole('heading', { name: 'Pending destination' }).closest('article')!;
  expect(within(pendingCard).getByRole('button', { name: 'Connect now' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Open peer network to approve' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Approve connection' })).not.toBeInTheDocument();
  expect(onOpenPeer).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox', { name: 'Peer server ID' })).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Server to connect' }), { key: 'Enter' });
  expect((await screen.findAllByRole('option')).map(node => node.textContent)).toEqual([
    'Managed destination (Administrator)', 'Owned destination (Owner)',
  ]);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('sends an explicit connect for owned and Administrator peers', async () => {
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
  fireEvent.click(screen.getByRole('button', { name: 'Connect servers' }));
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
  expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toEqual({ action: 'connect', peerGuildId: managed });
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


it('keeps filtered results and their original freshness through a pending or failed refresh', async () => {
  const checkedAt = Date.now();
  let answer: (response: Response) => void = () => {};
  const refresh = new Promise<Response>(resolve => { answer = resolve; });
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ checkedAt, checks: [
      { startedAt: checkedAt, status: 'uncertain' },
      { startedAt: checkedAt - 1000, status: 'applied' },
    ] }))
    .mockReturnValueOnce(refresh)
    .mockResolvedValueOnce(Response.json({ checkedAt: checkedAt + 60_000, checks: [
      { startedAt: checkedAt + 1000, status: 'rejected' },
    ] }));
  vi.stubGlobal('fetch', fetcher);
  Element.prototype.scrollIntoView ??= () => {};
  const { container } = render(<NetworkRoleHistoryView guildId={source} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load recent checks' }));
  expect(await screen.findByText('Check the member in Discord before trying again.')).toBeVisible();
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Filter role checks' }), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: 'Unconfirmed' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh checks' }));
  expect(screen.getByRole('button', { name: 'Refreshing checks' })).toBeDisabled();
  expect(screen.getByText('Check the member in Discord before trying again.')).toBeVisible();
  expect(screen.queryByText('The target role was added or already present.')).not.toBeInTheDocument();
  await act(async () => answer(new Response(null, { status: 503 })));
  expect(screen.getByRole('alert')).toHaveTextContent('Showing the last loaded checks');
  expect(container.querySelector('time')).toHaveAttribute('datetime', new Date(checkedAt).toISOString());
  expect(screen.getByText('Check the member in Discord before trying again.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry checks' }));
  expect(await screen.findByText('No loaded checks match that outcome.')).toBeVisible();
  expect(container.querySelector('time')).toHaveAttribute('datetime', new Date(checkedAt + 60_000).toISOString());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('clears previously loaded checks when the session is no longer authorized', async () => {
  const now = Date.now();
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ checkedAt: now, checks: [{ startedAt: now, status: 'applied' }] }))
    .mockResolvedValueOnce(new Response(null, { status: 401 })));
  render(<NetworkRoleHistoryView guildId={source} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load recent checks' }));
  expect(await screen.findByText('The target role was added or already present.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh checks' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign in again');
  expect(screen.queryByRole('list')).not.toBeInTheDocument();
  expect(screen.queryByText('Last loaded', { exact: false })).not.toBeInTheDocument();
});

it('never keeps or restores another guild’s results after switching', async () => {
  const now = Date.now();
  let answer: (response: Response) => void = () => {};
  const refresh = new Promise<Response>(resolve => { answer = resolve; });
  const payload = () => Response.json({ checkedAt: now, checks: [{ startedAt: now, status: 'applied' }] });
  const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(payload())
    .mockReturnValueOnce(refresh)
    .mockResolvedValueOnce(Response.json({ checkedAt: now, checks: [] }));
  vi.stubGlobal('fetch', fetcher);
  const { rerender } = render(<NetworkRoleHistoryView guildId={source} fixture={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load recent checks' }));
  expect(await screen.findByText('The target role was added or already present.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh checks' }));
  rerender(<NetworkRoleHistoryView guildId={owned} fixture={false} />);
  expect(screen.queryByRole('list')).not.toBeInTheDocument();
  expect(fetcher.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  await act(async () => answer(payload()));
  expect(screen.queryByRole('list')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Load recent checks' }));
  expect(await screen.findByText('No recent checks were recorded for this server.')).toBeVisible();
  expect(fetcher.mock.calls[2]?.[0]).toContain(owned);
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
  expect(await screen.findByText('Both installations and your Administrator access are verified.')).toBeVisible();
  expect(fetcher).toHaveBeenLastCalledWith('/api/guilds/' + source + '/network?verifyPeer=' + owned);
  await selectServer('managed');
  expect(screen.queryByText('Both installations and your Administrator access are verified.')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('filters the existing connection list by status and peer or network name without extra requests', async () => {
  const connectionWorkspace: NetworkWorkspace = { ...workspace, links: [...workspace.links,
    { ownerGuildId: source, peerGuildId: owned, networkName: 'Our network', state: 'active', ownDirectory: true, mutualDirectory: true },
    { ownerGuildId: managed, peerGuildId: source, networkName: 'Shared project', state: 'paused', ownDirectory: true, mutualDirectory: false },
  ] };
  const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith('/role-sync') ? { mappings: [] } : connectionWorkspace));
  vi.stubGlobal('fetch', fetcher);
  render(<NetworkConsoleView guildId={source} managedGuilds={guilds} csrfToken="fixture" />);
  const connections = within(await screen.findByRole('region', { name: 'Connections' }));
  await screen.findByText('No role mappings.');
  expect(connections.getByRole('button', { name: 'All 4' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(connections.getByRole('button', { name: 'Requests 2' }));
  expect(connections.getByRole('heading', { name: 'Incoming destination' })).toBeVisible();
  expect(connections.queryByRole('heading', { name: 'Owned destination' })).not.toBeInTheDocument();
  const search = connections.getByRole('searchbox', { name: 'Search connections' });
  fireEvent.change(search, { target: { value: '  SHARED PROJECT ' } });
  expect(connections.getByRole('status')).toHaveTextContent('No matching connections.');
  fireEvent.click(connections.getByRole('button', { name: 'Paused 1' }));
  expect(connections.getByRole('heading', { name: 'Managed destination' })).toBeVisible();
  fireEvent.change(search, { target: { value: owned } });
  expect(connections.getByRole('status')).toHaveTextContent('No matching connections.');
  fireEvent.click(connections.getByRole('button', { name: 'Clear filters' }));
  expect(search).toHaveValue('');
  fireEvent.change(search, { target: { value: owned } });
  expect(connections.getByRole('heading', { name: 'Owned destination' })).toBeVisible();
  expect(connections.queryByRole('heading', { name: 'Managed destination' })).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('shows sharing and role sync separately for the exact connection without sending a change', async () => {
  const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith('/role-sync') ? { mappings: [] } : {
    ...workspace,
    links: [...workspace.links, { ownerGuildId: source, peerGuildId: owned, networkName: 'Our network', state: 'active', ownDirectory: true, mutualDirectory: false }],
  }));
  vi.stubGlobal('fetch', fetcher);
  const view = render(<NetworkConsoleView guildId={source} managedGuilds={guilds} csrfToken="fixture" />);
  const connected = within((await screen.findByRole('heading', { name: 'Owned destination' })).closest('article')!);
  await screen.findByText('No role mappings.');
  fireEvent.click(connected.getByText('Connection details'));
  expect(connected.getByText(owned)).toBeVisible();
  expect(connected.queryByText(/waiting for the other owner|other owner has not enabled/i)).not.toBeInTheDocument();
  expect(connected.getByText('Directory sharing (optional)')).toBeVisible();
  expect(connected.getByText('Requires a separate role mapping. Connecting alone does not change roles.')).toBeVisible();
  const pendingConnection = within(screen.getByRole('heading', { name: 'Incoming destination' }).closest('article')!);
  fireEvent.click(pendingConnection.getByText('Connection details'));
  expect(pendingConnection.queryByText('Directory sharing (optional)')).not.toBeInTheDocument();
  expect(pendingConnection.getByText('Available after this connection is active.')).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search connections' }), { target: { value: 'stale' } });
  view.rerender(<NetworkConsoleView guildId={managed} managedGuilds={guilds} csrfToken={null} fixture />);
  expect(screen.getByRole('searchbox', { name: 'Search connections' })).toHaveValue('');
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('opens the unconnected fixture network directly and can inspect its request', async () => {
  const [{ default: App }, { FixturePreviewAdapter }, { FIXTURE_GUILDS }] = await Promise.all([
    import('../src/App'), import('../src/fixture/fixture-adapter'), import('../src/fixture/fixture-data'),
  ]);
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches: false, media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const original = window.location.pathname;
  try {
    history.replaceState({}, '', '/app/servers/' + FIXTURE_GUILDS[0].id + '/networks');
    render(<App adapter={new FixturePreviewAdapter('dual_operator', 'normal')} />);
    const connections = within(await screen.findByRole('region', { name: 'Connections' }, { timeout: 9000 }));
    fireEvent.click(connections.getByRole('button', { name: 'Requests 1' }));
    fireEvent.click(connections.getByText('Connection details'));
    expect(connections.queryByText('Directory sharing (optional)')).not.toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    cleanup();
    history.replaceState({}, '', original);
  }
}, 15_000);

const planAccount = '900000000000000010';
const otherPlanAccount = '900000000000000011';

async function addToPlan(query: string) {
  const plan = within(await screen.findByRole('region', { name: 'Connection plan' }));
  fireEvent.keyDown(plan.getByRole('combobox', { name: 'Add server to plan' }), { key: 'Enter' });
  const field = await screen.findByRole('combobox', { name: 'Search servers' });
  fireEvent.change(field, { target: { value: query } });
  fireEvent.keyDown(field, { key: 'Enter' });
  return plan;
}

it('keeps a plan browser-local and checks the chosen pair on demand before allowing an explicit request', async () => {
  localStorage.clear();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('?verifyPeer=')) return Response.json({ ready: true, mode: 'invite' });
    if (init?.method === 'POST') return Response.json({ ...workspace, links: [...workspace.links,
      { ownerGuildId: source, peerGuildId: owned, networkName: 'Our network', state: 'pending', ownDirectory: false, mutualDirectory: false },
    ] });
    return Response.json(workspace);
  });
  vi.stubGlobal('fetch', fetcher);
  const props = { guildId: source, accountId: planAccount, managedGuilds: guilds, csrfToken: 'fixture' };
  let view = render(<NetworkConsoleView {...props} />);
  await addToPlan('owned destination');
  const plan = await addToPlan('needs installation');
  expect(plan.getByText('2 of 8 servers')).toBeVisible();
  expect(plan.getByText('Check Setup on Needs installation.')).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
  view.unmount();
  view = render(<NetworkConsoleView {...props} />);
  const restored = within(await screen.findByRole('region', { name: 'Connection plan' }));
  expect(restored.getByText('2 of 8 servers')).toBeVisible();
  fireEvent.click(restored.getByRole('button', { name: 'Review connection for Owned destination' }));
  expect(screen.getByRole('combobox', { name: 'Server to connect' })).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Connect servers' })).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Check installations' }));
  expect(await screen.findByText('Both installations are verified. The other server owner must approve.')).toBeVisible();
  expect(fetcher.mock.calls[2]?.[0]).toContain('?verifyPeer=' + owned);
  expect(fetcher.mock.calls[2]?.[1]?.method).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Request connection' }));
  expect(await restored.findByText('Request pending')).toBeVisible();
  expect(JSON.parse(String(fetcher.mock.calls[3]?.[1]?.body))).toEqual({ action: 'invite', peerGuildId: owned });
  fireEvent.click(restored.getByRole('button', { name: 'View connection for Owned destination' }));
  expect(screen.getByRole('searchbox', { name: 'Search connections' })).toHaveValue(owned);
  expect(screen.getByRole('searchbox', { name: 'Search connections' })).toHaveFocus();
  expect(fetcher).toHaveBeenCalledTimes(4);
  view.rerender(<NetworkConsoleView {...props} accountId={otherPlanAccount} />);
  expect(within(await screen.findByRole('region', { name: 'Connection plan' })).getByText('0 of 8 servers')).toBeVisible();
  localStorage.clear();
});

it('hides an inaccessible peer name and never restores a live plan in fixture or another guild', async () => {
  localStorage.clear();
  const fetcher = vi.fn(async () => Response.json(workspace));
  vi.stubGlobal('fetch', fetcher);
  const props = { guildId: source, accountId: planAccount, managedGuilds: guilds, csrfToken: 'fixture' };
  const view = render(<NetworkConsoleView {...props} />);
  await addToPlan('owned destination');
  view.rerender(<NetworkConsoleView {...props} managedGuilds={guilds.map(server => server.id === owned ? { ...server, authorityReason: 'revoked_or_missing' } : server)} />);
  const unavailable = within(screen.getByRole('region', { name: 'Connection plan' }));
  expect(unavailable.queryByText('Owned destination')).not.toBeInTheDocument();
  expect(unavailable.getByText('Access unavailable')).toBeVisible();
  view.rerender(<NetworkConsoleView {...props} fixture />);
  expect(within(await screen.findByRole('region', { name: 'Connection plan' })).getByText('0 of 8 servers')).toBeVisible();
  view.rerender(<NetworkConsoleView {...props} guildId={owned} />);
  expect(within(await screen.findByRole('region', { name: 'Connection plan' })).getByText('0 of 8 servers')).toBeVisible();
  localStorage.clear();
});

it('runs the plan from the real fixture route without network calls or Discord changes', async () => {
  localStorage.clear();
  const [{ default: App }, { FixturePreviewAdapter }, { FIXTURE_GUILDS }] = await Promise.all([
    import('../src/App'), import('../src/fixture/fixture-adapter'), import('../src/fixture/fixture-data'),
  ]);
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches: false, media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const original = window.location.pathname;
  try {
    history.replaceState({}, '', '/app/servers/' + FIXTURE_GUILDS[0].id + '/networks');
    render(<App adapter={new FixturePreviewAdapter('dual_operator', 'normal')} />);
    const plan = await addToPlan(FIXTURE_GUILDS[1].name);
    expect(plan.getByText(FIXTURE_GUILDS[1].name)).toBeVisible();
    expect(plan.getByText('1 of 8 servers')).toBeVisible();
    fireEvent.click(plan.getByRole('button', { name: 'Remove ' + FIXTURE_GUILDS[1].name + ' from plan' }));
    expect(plan.getByText('0 of 8 servers')).toBeVisible();
    expect(plan.getByRole('heading', { name: 'Connection plan' })).toHaveFocus();
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    localStorage.clear();
    cleanup();
    history.replaceState({}, '', original);
  }
}, 15_000);

// An administrator who owns neither server does not need to switch to an owner account.
it('lets an administrator on both servers complete a pending connection', async () => {
  const bothAdmins = guilds.map(entry => (entry.id === source || entry.id === incoming
    ? { ...entry, authorityReason: 'administrator' as const } : entry));
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => Response.json(init?.method === 'POST'
    ? { ...workspace, links: workspace.links.map(link => link.ownerGuildId === incoming ? { ...link, state: 'active' } : link) }
    : workspace));
  vi.stubGlobal('fetch', fetcher);
  render(<NetworkConsoleView guildId={source} managedGuilds={bothAdmins} csrfToken="fixture" />);
  const incomingCard = (await screen.findByRole('heading', { name: 'Incoming destination' })).closest('article')!;
  expect(within(incomingCard).queryByRole('button', { name: 'Approve connection' })).not.toBeInTheDocument();
  fireEvent.click(within(incomingCard).getByRole('button', { name: 'Connect now' }));
  expect(await within(incomingCard).findByText('Connected', { exact: true })).toBeVisible();
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({ action: 'connect', peerGuildId: incoming });
});

it('shows connected servers before setup without directory consent and opens their controls in place', async () => {
  const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith('/role-sync') ? { mappings: [] } : { ...workspace, links: [
    { ...workspace.links[0], peerGuildId: managed, state: 'active' },
  ] }));
  vi.stubGlobal('fetch', fetcher);
  const open = vi.fn();
  render(<NetworkConsoleView guildId={source} managedGuilds={guilds} csrfToken="fixture" onOpenPeer={open} />);
  const roster = within(await screen.findByRole('region', { name: 'Network servers' }));
  expect(roster.getByText('Managed destination')).toBeVisible();
  expect(roster.getByText('1 connected')).toBeVisible();
  expect(roster.getByText('Connected')).toBeVisible();
  expect(screen.queryByText('Allow peer in directory')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Approve connection' })).not.toBeInTheDocument();
  fireEvent.click(roster.getByRole('button', { name: 'Manage connection to Managed destination' }));
  expect(screen.getByRole('searchbox', { name: 'Search connections' })).toHaveValue(managed);
  expect(screen.getByText('Connection details')).toHaveFocus();
  expect(screen.queryByText(/waiting for the other owner|other owner has not enabled/i)).not.toBeInTheDocument();
  const sharing = screen.getByText('Directory sharing (optional)');
  sharing.closest('details')!.open = true;
  expect(screen.getByRole('switch', { name: 'Share connected server in directory' })).toHaveAccessibleDescription(expect.stringContaining('doesn’t affect your access'));
  expect(open).not.toHaveBeenCalled();
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    '/api/guilds/' + source + '/network', '/api/guilds/' + source + '/network/role-sync',
  ]);
});
