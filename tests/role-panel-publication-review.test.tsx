/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RolePanelsView } from '../src/components/RolePanelsView';
import type { RolePanel } from '../shared/role-panels';

const guild = '190000000000000001', channel = '190000000000000002';
const role = '190000000000000003', required = '190000000000000004';
const panel: RolePanel = {
  id: 'a'.repeat(32), revision: 'b'.repeat(32), enabled: false, messageId: null,
  channelId: channel, title: 'Community events', description: 'Follow the events that fit.',
  layout: 'select', mode: 'one', prerequisiteRoleId: required, options: [{ roleId: role, label: 'Movie nights' }],
};
const inventory = {
  channels: [{ id: channel, name: 'choose-roles' }], roles: [{ id: role, name: 'Movie Nights Role' }],
  prerequisites: [{ id: required, name: 'Member' }], canReadAuditLog: true,
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function openSaved() {
  fireEvent.click(await screen.findByRole('button', { name: /Community events/ }));
}
async function review() {
  fireEvent.click(screen.getByRole('button', { name: 'Review publication' }));
  return within(await screen.findByRole('alertdialog', { name: 'Review role panel' }));
}

it('reviews the exact draft and sends only once after explicit confirmation', async () => {
  const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ panels: [panel], inventory }))
    .mockResolvedValueOnce(Response.json({ panel: { ...panel, enabled: true, messageId: '190000000000000005' } }));
  vi.stubGlobal('fetch', fetcher);
  render(<RolePanelsView guildId={guild} fixture={false} csrfToken="fixture" />);
  await openSaved();
  const first = await review();
  expect(first.getByRole('region', { name: 'Draft message' })).toHaveTextContent('Follow the events that fit.');
  expect(first.getByRole('list', { name: 'Draft option labels' })).toHaveTextContent('Movie nights');
  expect(first.getByText('#choose-roles was in the eligible channel list when loaded.')).toBeVisible();
  expect(first.getByText('Checked on publish')).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(first.getByRole('button', { name: 'Back to settings' }));
  expect(fetcher).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review publication' })).toHaveFocus());
  fireEvent.click((await review()).getByRole('button', { name: 'Post to Discord' }));
  expect(await screen.findByText('Role panel posted.')).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1]?.[1]?.method).toBe('POST');
  expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toMatchObject({ action: 'publish', id: panel.id, revision: panel.revision });
});

it('distinguishes unverified inventory from known missing channel, role and audit permissions', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ panels: [panel], inventory: null }))
    .mockResolvedValueOnce(Response.json({ panels: [panel], inventory: { channels: [], roles: [], prerequisites: [], canReadAuditLog: false } }));
  vi.stubGlobal('fetch', fetcher);
  const first = render(<RolePanelsView guildId={guild} fixture={false} csrfToken="fixture" />);
  await openSaved();
  const pending = await review();
  expect(pending.getByText(/could not verify this channel/)).toBeVisible();
  expect(pending.getAllByText('Not verified')).toHaveLength(4);
  expect(pending.getByRole('button', { name: 'Post to Discord' })).toBeDisabled();
  first.unmount();
  render(<RolePanelsView guildId={guild} fixture={false} csrfToken="fixture" />);
  await openSaved();
  const blocked = await review();
  expect(blocked.queryByText('Not verified')).not.toBeInTheDocument();
  expect(blocked.getByText(/Choose another channel/)).toBeVisible();
  expect(blocked.getByText(/Unavailable options: Movie nights/)).toBeVisible();
  expect(blocked.getByText(/Choose a role from Required role/)).toBeVisible();
  expect(blocked.getByText(/Give Intendant View Audit Log/)).toBeVisible();
  expect(blocked.getByRole('button', { name: 'Post to Discord' })).toBeDisabled();
  expect(fetcher.mock.calls.every(call => !call[1]?.method)).toBe(true);
});

it('guides the unsaved draft without claiming that Discord can post it', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<RolePanelsView guildId={guild} fixture csrfToken={null} />);
  await screen.findByLabelText('Title');
  const dialog = await review();
  expect(dialog.getByText('Choose a Discord channel in Channel.')).toBeVisible();
  expect(dialog.getByText('Use Save draft before posting.')).toBeVisible();
  expect(dialog.getByRole('button', { name: 'Apply in fixture' })).toBeDisabled();
  expect(fetcher).not.toHaveBeenCalled();
});
