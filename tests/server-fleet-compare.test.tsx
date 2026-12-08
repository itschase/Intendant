// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ServerFleetCompare } from '@/components/ServerFleetCompare';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { AdapterError } from '@/lib/data-adapter';
import { fleetReadFailure, inspectFleetResult } from '@/lib/server-fleet';

const fixture = () => new FixturePreviewAdapter('dual_operator', 'normal');
const alder = '100000000000000001';
const birch = '200000000000000002';
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function select(name: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Add server to comparison' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name }));
}

it('reads only explicitly selected managed servers, one at a time, and opens the chosen server and workspace', async () => {
  const adapter = fixture();
  const guilds = await adapter.listGuilds();
  const alderRoles = await adapter.getGuildRoles(alder);
  const birchRoles = await adapter.getGuildRoles(birch);
  let resolve!: (roles: typeof alderRoles) => void;
  const read = vi.spyOn(adapter, 'getGuildRoles').mockImplementation(id =>
    id === alder ? new Promise(complete => { resolve = complete; }) : Promise.resolve(birchRoles));
  const navigate = vi.fn();
  render(<ServerFleetCompare guilds={guilds} adapter={adapter} onOpenWorkspace={navigate} />);
  expect(read).not.toHaveBeenCalled();
  await select('Alder Community');
  await select('Birch Workshop');
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Check selected servers' }));
  expect(read.mock.calls).toEqual([[alder]]);
  resolve(alderRoles);
  expect(await screen.findByText('Check finished for 2 servers.')).toBeVisible();
  expect(read.mock.calls).toEqual([[alder], [birch]]);
  const results = screen.getByRole('list', { name: 'Server comparison results' });
  expect(within(results).getByText('2 checked')).toBeVisible();
  expect(within(results).getByText(/Manage Roles: Granted/)).toBeVisible();
  fireEvent.click(within(results).getByRole('button', { name: 'Open Channel Directory for Alder Community' }));
  expect(navigate).toHaveBeenCalledWith(alder, 'channel-directory');
});

it('stops on throttling, marks the remaining guild unchecked and honors the backoff without new reads', async () => {
  const adapter = fixture();
  const guilds = await adapter.listGuilds();
  const alderRoles = await adapter.getGuildRoles(alder);
  const read = vi.spyOn(adapter, 'getGuildRoles').mockResolvedValue({ ...alderRoles, rateLimited: true, retryAfterSeconds: 55 });
  render(<ServerFleetCompare guilds={guilds} adapter={adapter} onOpenWorkspace={vi.fn()} />);
  await select('Alder Community');
  await select('Birch Workshop');
  fireEvent.click(screen.getByRole('button', { name: 'Check selected servers' }));
  expect(await screen.findByText('Discord limited the check. Remaining servers were not checked.')).toBeVisible();
  expect(screen.getByText('Discord rate limit')).toBeVisible();
  expect(screen.getByText('Not checked')).toBeVisible();
  expect(screen.queryByRole('button', { name: /open roles/i })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Check selected servers' }));
  expect(screen.getByText(/wait \d+s before checking/i)).toBeVisible();
  expect(read.mock.calls).toEqual([[alder]]);
});

it('clears all permission evidence after session loss and hides servers removed from the authorized list', async () => {
  const adapter = fixture();
  const guilds = await adapter.listGuilds();
  const props = { adapter, onOpenWorkspace: vi.fn() };
  const { rerender } = render(<ServerFleetCompare guilds={guilds} {...props} />);
  await select('Alder Community');
  await select('Birch Workshop');
  fireEvent.click(screen.getByRole('button', { name: 'Check selected servers' }));
  expect(await screen.findByText('Check finished for 2 servers.')).toBeVisible();
  vi.spyOn(adapter, 'getGuildRoles').mockRejectedValue(new AdapterError(401, 'UNAUTHENTICATED', 'expired'));
  fireEvent.click(screen.getByRole('button', { name: 'Check selected servers' }));
  expect(await screen.findByText(/sign in again/i)).toBeVisible();
  expect(screen.queryByRole('button', { name: /open roles/i })).toBeNull();
  rerender(<ServerFleetCompare guilds={guilds.filter(g => g.id !== alder)} {...props} />);
  expect(screen.queryByRole('heading', { name: 'Alder Community' })).toBeNull();
});

it('does not infer posting permission from role data or present another server as checked', async () => {
  const roles = await fixture().getGuildRoles(alder);
  expect(inspectFleetResult(roles, birch).observation).toEqual({ state: 'denied' });
  const partial = inspectFleetResult({
    ...roles, channelCoverage: { ...roles.channelCoverage, status: 'unknown', summary: 'Discord rate-limited channel lookup.' },
  }, alder);
  expect(partial).toMatchObject({ observation: { state: 'verified', channels: null }, retryDelay: 30 });
});

it('limits the explicit shortlist to four and excludes servers lacking management authority', async () => {
  const adapter = fixture();
  const [source] = await adapter.listGuilds();
  const read = vi.spyOn(adapter, 'getGuildRoles');
  const guilds = Array.from({ length: 6 }, (_, index) => ({
    ...source, id: String(800_000_000_000_000_000n + BigInt(index)), name: 'Server ' + index,
    authorityReason: index === 5 ? 'revoked_or_missing' as const : 'administrator' as const,
  }));
  render(<ServerFleetCompare guilds={guilds} adapter={adapter} onOpenWorkspace={vi.fn()} />);
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Add server to comparison' }), { key: 'ArrowDown' });
  expect(screen.queryByRole('option', { name: 'Server 5' })).toBeNull();
  fireEvent.click(await screen.findByRole('option', { name: 'Server 0' }));
  for (let index = 1; index < 4; index += 1) await select('Server ' + index);
  expect(screen.getByText('4 of 4 selected')).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Add server to comparison' })).toBeDisabled();
  expect(read).not.toHaveBeenCalled();
});

it('stops reading the rest of a run when leaving the comparison', async () => {
  const adapter = fixture();
  const guilds = await adapter.listGuilds();
  const alderRoles = await adapter.getGuildRoles(alder);
  let resolve!: (roles: typeof alderRoles) => void;
  const read = vi.spyOn(adapter, 'getGuildRoles').mockImplementation(() => new Promise(complete => { resolve = complete; }));
  const { unmount } = render(<ServerFleetCompare guilds={guilds} adapter={adapter} onOpenWorkspace={vi.fn()} />);
  await select('Alder Community');
  await select('Birch Workshop');
  fireEvent.click(screen.getByRole('button', { name: 'Check selected servers' }));
  unmount();
  resolve(alderRoles);
  await Promise.resolve();
  expect(read.mock.calls).toEqual([[alder]]);
});

it('uses the retry delay when guild authority verification returns a wrapped throttle', () => {
  const error = new AdapterError(503, 'DISCORD_AUTHORITY_UNAVAILABLE',
    'Discord is rate limiting verification. Try again in about 55 seconds.');
  expect(fleetReadFailure(error)).toEqual({ observation: { state: 'limited' }, retryDelay: 55 });
});

it('compares the selected checked role settings without requesting more Discord data', async () => {
  const adapter = fixture();
  const guilds = await adapter.listGuilds();
  const read = vi.spyOn(adapter, 'getGuildRoles');
  render(<ServerFleetCompare guilds={guilds} adapter={adapter} onOpenWorkspace={vi.fn()} />);
  await select('Alder Community');
  await select('Birch Workshop');
  expect(screen.queryByText('Compare role settings')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Check selected servers' }));
  expect(await screen.findByText('Check finished for 2 servers.')).toBeVisible();
  fireEvent.click(screen.getByText('Compare role settings'));
  const scope = screen.getByRole('region', { name: 'Cross-server role settings' });
  fireEvent.keyDown(within(scope).getByRole('combobox', { name: 'Reference server' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Alder Community' }));
  fireEvent.keyDown(within(scope).getByRole('combobox', { name: 'Compare with' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Birch Workshop' }));
  expect(within(scope).getByText(/^Missing here: \d+$/)).toBeVisible();
  expect(within(scope).getByText(/^Only here: \d+$/)).toBeVisible();
  fireEvent.change(within(scope).getByLabelText('Find a role'), { target: { value: 'not-an-existing-role' } });
  expect(within(scope).getByText('No roles match this view.')).toBeVisible();
  expect(read.mock.calls).toEqual([[alder], [birch]]);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Birch Workshop from comparison' }));
  expect(screen.queryByText('Compare role settings')).toBeNull();
});
