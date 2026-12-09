// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChannelDirectoryView } from '../src/components/ChannelDirectoryView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

const guildId = '100000000000000001';
const otherGuildId = '200000000000000002';
const fixture = () => new FixturePreviewAdapter('dual_operator', 'normal');
afterEach(() => cleanup());

it('checks the visible fixture channels only on request and supports filtering without new Discord reads', async () => {
  const source = fixture();
  const adapter = source;
  vi.spyOn(source, 'getGuildRoles');
  render(<ChannelDirectoryView guildId={guildId} guildName="Alder Community" adapter={adapter} />);
  expect(screen.getByRole('heading', { name: 'Channel Directory' })).toBeVisible();
  expect(adapter.getGuildRoles).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Check channels' }));
  const rows = await screen.findByRole('list', { name: 'Checked channels' });
  expect(adapter.getGuildRoles).toHaveBeenCalledExactlyOnceWith(guildId);
  expect(within(rows).getByRole('link', { name: /announcements/ })).toHaveAttribute('href',
    'https://discord.com/channels/100000000000000001/100000000000000901');
  const botCheck = within(rows).getByRole('list', { name: 'Bot permissions for announcements' });
  expect(within(botCheck).getAllByText('Allowed')).toHaveLength(4);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Find a channel' }), {
    target: { value: 'https://discord.com/channels/100000000000000001/100000000000000902/100000000000001001' },
  });
  expect(within(rows).getByRole('link', { name: /event-stage-prep/ })).toBeVisible();
  expect(within(rows).queryByRole('link', { name: /announcements/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show blocked' }));
  expect(screen.getByText('No channels match these filters.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getAllByRole('link')).toHaveLength(2);
  expect(adapter.getGuildRoles).toHaveBeenCalledTimes(1);
});

it('shows only verified channel flags, removes previous evidence on recheck and handles access loss', async () => {
  const valid = await fixture().getGuildRoles(guildId);
  const channel = valid.deliveryChannels![0];
  const adapter = {
    getGuildRoles: vi.fn()
      .mockResolvedValueOnce({ ...valid, deliveryChannels: [{ ...channel, canAttach: false }] })
      .mockResolvedValueOnce({ ...valid, userAuthority: { ...valid.userAuthority, authorized: false } }),
  };
  render(<ChannelDirectoryView guildId={guildId} adapter={adapter} />);
  fireEvent.click(screen.getByRole('button', { name: 'Check channels' }));
  const rows = await screen.findByRole('list', { name: 'Checked channels' });
  expect(within(rows).getByText('Blocked').closest('li')).toHaveTextContent('Attach files');
  fireEvent.click(screen.getByRole('button', { name: 'Recheck channels' }));
  expect(screen.queryByRole('list', { name: 'Checked channels' })).toBeNull();
  expect(await screen.findByRole('alert')).toHaveTextContent('Access to this server could not be confirmed.');
  expect(screen.queryByText(channel.name)).toBeNull();
});

it('honors Discord rate limits and discards an in-flight prior server response', async () => {
  const valid = await fixture().getGuildRoles(guildId);
  let resolve!: (value: typeof valid) => void;
  const promise = new Promise<typeof valid>(complete => { resolve = complete; });
  const adapter = { getGuildRoles: vi.fn().mockReturnValueOnce(promise).mockResolvedValueOnce({
    ...valid, guild: { ...valid.guild, id: otherGuildId }, rateLimited: true, retryAfterSeconds: 120,
  }) };
  const { rerender } = render(<ChannelDirectoryView guildId={guildId} adapter={adapter} />);
  fireEvent.click(screen.getByRole('button', { name: 'Check channels' }));
  rerender(<ChannelDirectoryView guildId={otherGuildId} adapter={adapter} />);
  resolve(valid);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check channels' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Check channels' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Discord is limiting channel checks.');
  fireEvent.click(screen.getByRole('button', { name: 'Recheck channels' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/Wait \d+s/);
  expect(adapter.getGuildRoles).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('list', { name: 'Checked channels' })).toBeNull();
});

it('searches verified categories without an additional Discord request', async () => {
  const adapter=fixture();
  vi.spyOn(adapter,'getGuildRoles');
  render(<ChannelDirectoryView guildId={guildId} adapter={adapter} />);
  fireEvent.click(screen.getByRole('button',{name:'Check channels'}));
  const rows=await screen.findByRole('list',{name:'Checked channels'});
  fireEvent.change(screen.getByRole('searchbox',{name:'Find a channel'}),{target:{value:'#event-stage-prep creator operations'}});
  expect(within(rows).getByRole('link',{name:/event-stage-prep in Creator operations/})).toBeVisible();
  expect(within(rows).queryByRole('link',{name:/announcements/})).not.toBeInTheDocument();
  expect(adapter.getGuildRoles).toHaveBeenCalledExactlyOnceWith(guildId);
});

it('opens a linked channel as a filter without automatically checking Discord',async()=>{
  const adapter=fixture();
  vi.spyOn(adapter,'getGuildRoles');
  const initialChannel='100000000000000902';
  render(<ChannelDirectoryView guildId={guildId} adapter={adapter} initialChannel={initialChannel} />);
  expect(screen.getByText(/permissions for the linked channel/)).toBeVisible();
  expect(adapter.getGuildRoles).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Check channels'}));
  const rows=await screen.findByRole('list',{name:'Checked channels'});
  expect(screen.getByRole('searchbox',{name:'Find a channel'})).toHaveValue(initialChannel);
  expect(within(rows).getAllByRole('link')).toHaveLength(1);
  expect(within(rows).getByRole('link',{name:/event-stage-prep/})).toBeVisible();
  expect(adapter.getGuildRoles).toHaveBeenCalledExactlyOnceWith(guildId);
});
