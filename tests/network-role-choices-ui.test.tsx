// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import NetworkRoleSync from '../src/components/NetworkRoleSync';

beforeAll(() => { HTMLElement.prototype.scrollIntoView ??= vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('loads role names only after choosing a server, filters by name, and submits the exact verified selection', async () => {
  const guildId = '100000000000000001', peerGuildId = '100000000000000002';
  const sourceRoleId = '200000000000000001', targetRoleId = '200000000000000002';
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ mappings: [] }))
    .mockResolvedValueOnce(Response.json({ source: [{ id: sourceRoleId, name: 'Clippers' }, { id: '200000000000000003', name: 'Other role' }],
      target: [{ id: targetRoleId, name: 'Video team' }] }))
    .mockResolvedValueOnce(Response.json({ mappings: [] }));
  vi.stubGlobal('fetch', fetcher);
  render(<NetworkRoleSync guildId={guildId} csrfToken="fixture" serverNames={{ [peerGuildId]: 'Clips server' }} links={[
    { ownerGuildId: guildId, peerGuildId, networkName: 'Network', state: 'active', ownDirectory: false, mutualDirectory: false },
  ]} />);
  const server = await screen.findByRole('combobox', { name: 'Target server' });
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(server, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Clips server' }));
  const source = await screen.findByRole('combobox', { name: 'Source role' });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search source roles' }), { target: { value: 'clip' } });
  expect(screen.queryByRole('option', { name: 'Other role' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Propose mapping' })).toBeDisabled();
  fireEvent.change(source, { target: { value: sourceRoleId } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Target role' }), { target: { value: targetRoleId } });
  fireEvent.click(screen.getByRole('button', { name: 'Propose mapping' }));
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ action: 'propose', ownerGuildId: guildId, peerGuildId, sourceRoleId, targetRoleId });
});
