// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ServerHome } from '../src/components/ServerHome';
import { FIXTURE_GUILDS } from '../src/fixture/fixture-data';

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

it('moves a favorite installed server first without opening it or changing access', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ networks: [], limited: false })));
  const onOpen = vi.fn();
  const first = { ...FIXTURE_GUILDS[0], name: 'First server', installationStatus: 'installed' as const };
  const last = { ...FIXTURE_GUILDS[1], name: 'Last server', installationStatus: 'installed' as const };
  const base = { guilds: [last, first], isFixture: false, refreshing: false, accountId: '100000000000000101',
    onOpen, onInstall: vi.fn(), onRefresh: vi.fn(), onLookup: vi.fn() };
  const links = () => screen.getAllByRole('link', { name: /^(First|Last) server/ });
  const view = render(<ServerHome {...base} />);
  expect(links()[0]).toHaveTextContent('First server');
  fireEvent.click(screen.getByRole('button', { name: 'Last server favorite' }));
  expect(links()[0]).toHaveTextContent('Last server');
  expect(screen.getByRole('button', { name: 'Last server favorite' })).toHaveAttribute('aria-pressed', 'true');
  expect(onOpen).not.toHaveBeenCalled();
  view.rerender(<ServerHome {...base} accountId="100000000000000102" />);
  expect(links()[0]).toHaveTextContent('First server');
  view.rerender(<ServerHome {...base} isFixture />);
  expect(links()[0]).toHaveTextContent('First server');
  view.rerender(<ServerHome {...base} />);
  expect(links()[0]).toHaveTextContent('Last server');
  fireEvent.click(links()[0]);
  expect(onOpen).toHaveBeenCalledWith(last.id, 'overview');

  view.rerender(<ServerHome {...base} guilds={[first]} />);
  expect(screen.queryByText('Last server')).not.toBeInTheDocument();
  await screen.findByText('No networks found for the servers you administer.');
  expect(screen.queryByRole('button', { name: 'Last server favorite' })).not.toBeInTheDocument();
});

it('requires explicit confirmation before revoking every account session and shows failures', async () => {
  const revoke = vi.fn().mockRejectedValueOnce(new Error('Try again later.')).mockResolvedValueOnce(undefined);
  render(<ServerHome guilds={[]} isFixture={false} refreshing={false} accountId="100000000000000101"
    onOpen={vi.fn()} onInstall={vi.fn()} onRefresh={vi.fn()} onLookup={vi.fn()} onSignOutEverywhere={revoke} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
  expect(revoke).not.toHaveBeenCalled();
  const dialog = within(screen.getByRole('alertdialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Sign out everywhere' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent('Try again later.');
  fireEvent.click(dialog.getByRole('button', { name: 'Sign out everywhere' }));
  expect(revoke).toHaveBeenCalledTimes(2);
});

it('automatically loads the account network portfolio and clears it when the account changes', async () => {
  const guild = { ...FIXTURE_GUILDS[0], installationStatus: 'installed' as const, authorityReason: 'owner' as const };
  const props = { guilds: [guild], isFixture: false, refreshing: false, accountId: '100000000000000101',
    onOpen: vi.fn(), onInstall: vi.fn(), onRefresh: vi.fn(), onLookup: vi.fn() };
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({
    networks: [{ guildId: guild.id, name: 'Example network', connected: 1, pending: 1, paused: 0 }], limited: false,
  })).mockResolvedValueOnce(Response.json({ error: 'Could not verify your servers.' }, { status: 503 }))
    .mockImplementation(async () => Response.json({ networks: [], limited: false }));
  vi.stubGlobal('fetch', fetcher);
  const view = render(<ServerHome {...props} />);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Loading networks' })).toBeDisabled();
  fireEvent.click(await screen.findByRole('link', { name: /Example network/ }));
  expect(props.onOpen).toHaveBeenCalledWith(guild.id, 'networks');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh networks' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not verify your servers.');
  expect(screen.queryByText('Example network')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry networks' }));
  expect(await screen.findByText('No networks found for the servers you administer.')).toBeVisible();
  view.rerender(<ServerHome {...props} accountId="100000000000000102" />);
  expect(screen.getByRole('button', { name: 'Loading networks' })).toBeDisabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(await screen.findByText('No networks found for the servers you administer.')).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it('does not show a late response after administrator access disappears', async () => {
  const guild = { ...FIXTURE_GUILDS[0], installationStatus: 'installed' as const, authorityReason: 'administrator' as const };
  const props = { guilds: [guild], isFixture: false, refreshing: false, accountId: '100000000000000101',
    onOpen: vi.fn(), onInstall: vi.fn(), onRefresh: vi.fn(), onLookup: vi.fn() };
  let resolve!: (response: Response) => void;
  const pending = new Promise<Response>(done => { resolve = done; });
  const fetcher = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(() => pending);
  vi.stubGlobal('fetch', fetcher);
  const view = render(<ServerHome {...props} />);
  expect(fetcher).toHaveBeenCalledOnce();
  view.rerender(<ServerHome {...props} guilds={[{ ...guild, authorityReason: 'manage_guild' }]} />);
  expect(fetcher.mock.calls[0][1].signal?.aborted).toBe(true);
  await act(async () => resolve(Response.json({
    networks: [{ guildId: guild.id, name: 'Private network', connected: 1, pending: 0, paused: 0 }], limited: false,
  })));
  expect(screen.queryByRole('heading', { name: 'Your networks' })).not.toBeInTheDocument();
  expect(screen.queryByText('Private network')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledOnce();
});
