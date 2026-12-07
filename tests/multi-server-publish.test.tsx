// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { MultiServerPublishView, type MultiServerDirectPublishInput } from '../src/components/MultiServerPublishView';
import type { EmbedPublicationRecord, EmbedsWorkspaceResponse } from '../shared/types';

const guilds = [{ id: '100000000000000001', name: 'Alder' }, { id: '100000000000000002', name: 'Birch' }];
const channels = ['100000000000000101', '100000000000000102'];
type Result = { ok: boolean; publication?: EmbedPublicationRecord | null };
beforeAll(() => {
  Element.prototype.scrollIntoView ??= vi.fn();
  HTMLElement.prototype.hasPointerCapture ??= vi.fn(() => false);
  HTMLElement.prototype.releasePointerCapture ??= vi.fn();
});
afterEach(cleanup);

function workspace(guildId: string): EmbedsWorkspaceResponse {
  const guild = guilds.find(item => item.id === guildId) ?? guilds[0];
  const index = guilds.indexOf(guild);
  return { guild, channelsStatus: 'available', availableChannels: [
    { id: channels[index], name: 'general', isThread: false, botCanSend: true },
    { id: channels[1 - index], name: 'staff-only', isThread: false, botCanSend: false },
  ] } as EmbedsWorkspaceResponse;
}

function publication(guildId: string, channelId: string, status: EmbedPublicationRecord['status'] = 'sent') {
  return { id: 'studio-' + guildId, guildId, channelId, threadId: null, senderMode: 'bot', isTest: false, status,
    discordMessageId: status === 'sent' ? '100000000000001234' : null } as EmbedPublicationRecord;
}

async function pick(label: string, option: string) {
  const field = screen.getByRole('combobox', { name: label });
  field.focus();
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: option }), { key: 'Enter' });
}

async function selectTargets() {
  for (const guild of guilds) {
    await pick('Server', guild.name);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add server' })));
    await pick('Channel for ' + guild.name, '#general');
  }
}

it('uses explicit independent server destinations, verifies each receipt, and does not replay a partial batch', async () => {
  const load = vi.fn(async (guildId: string) => workspace(guildId));
  let finish!: (result: Result) => void;
  const publish = vi.fn((guildId: string, input: MultiServerDirectPublishInput): Promise<Result> => guildId === guilds[0].id ?
    new Promise(resolve => { finish = resolve; }) : Promise.resolve({ ok: false, publication: publication(guildId, input.channelId, 'ambiguous') }));
  render(<MultiServerPublishView guilds={guilds} isFixture={false} onLoadDestinations={load} onPublish={publish} />);
  fireEvent.change(screen.getByLabelText('Discord message'), { target: { value: 'Hello from both servers' } });
  expect(screen.getByRole('button', { name: 'Review destinations' })).toBeDisabled();
  await selectTargets();
  expect(load.mock.calls).toEqual(guilds.map(guild => [guild.id]));
  fireEvent.click(screen.getByRole('button', { name: 'Review destinations' }));
  const dialog = within(await screen.findByRole('alertdialog', { name: 'Publish to 2 servers?' }));
  expect(dialog.getByText('Alder / #general')).toBeInTheDocument();
  expect(dialog.getByText('Birch / #general')).toBeInTheDocument();
  expect(publish).not.toHaveBeenCalled();
  const button = dialog.getByRole('button', { name: 'Publish messages' });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(publish).toHaveBeenCalledExactlyOnceWith(guilds[0].id, expect.objectContaining({
    channelId: channels[0], senderMode: 'bot', allowedRoleIds: [], draft: expect.objectContaining({ content: 'Hello from both servers' }),
  }));
  await act(async () => finish({ ok: true, publication: publication(guilds[0].id, channels[0]) }));
  const results = within(await screen.findByRole('region', { name: 'Publishing results' }));
  expect(results.getByText(/Not confirmed/)).toBeInTheDocument();
  expect(results.getByRole('link', { name: 'View message' })).toHaveAttribute('href',
    'https://discord.com/channels/' + guilds[0].id + '/' + channels[0] + '/100000000000001234');
  expect(publish.mock.calls[1][0]).toBe(guilds[1].id);
  expect(publish.mock.calls[1][1].idempotencyKey).not.toBe(publish.mock.calls[0][1].idempotencyKey);
  expect(results.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Discord message')).toHaveValue('');
  expect(publish).toHaveBeenCalledTimes(2);
});

it('blocks destinations returned for the wrong guild and cancels a valid review without sending', async () => {
  const publish = vi.fn(async () => ({ ok: true }));
  const { rerender } = render(<MultiServerPublishView guilds={guilds} isFixture onLoadDestinations={async () => workspace(guilds[1].id)} onPublish={publish} />);
  await pick('Server', 'Alder');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add server' })));
  expect(screen.getByText(/No verified channel available/)).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Channel for Alder' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove Alder' }));
  rerender(<MultiServerPublishView guilds={guilds} isFixture onLoadDestinations={async guildId => workspace(guildId)} onPublish={publish} />);
  await selectTargets();
  fireEvent.change(screen.getByLabelText('Discord message'), { target: { value: 'No send on cancel' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review destinations' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(publish).not.toHaveBeenCalled();
});


it('does not begin another destination after the publishing view closes', async () => {
  let finish!: (result: Result) => void;
  const publish = vi.fn((): Promise<Result> => new Promise(resolve => { finish = resolve; }));
  const { unmount } = render(<MultiServerPublishView guilds={guilds} isFixture onLoadDestinations={async guildId => workspace(guildId)} onPublish={publish} />);
  await selectTargets();
  fireEvent.change(screen.getByLabelText('Discord message'), { target: { value: 'Stop after closing the view' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review destinations' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Publish messages' }));
  expect(publish).toHaveBeenCalledTimes(1);
  unmount();
  await act(async () => finish({ ok: true, publication: publication(guilds[0].id, channels[0]) }));
  expect(publish).toHaveBeenCalledTimes(1);
});
