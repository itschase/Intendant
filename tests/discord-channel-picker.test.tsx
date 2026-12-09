// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DiscordChannelPicker } from '../src/components/DiscordChannelPicker';

afterEach(cleanup);

it('filters channel names locally and does not select inaccessible results', async () => {
  const change = vi.fn();
  render(<DiscordChannelPicker label="Destination" choices={[
    { id: '1', name: 'general' },
    { id: '2', name: 'creator-news', disabled: true },
    { id: '3', name: 'creator-updates' },
  ]} value="stale" onChange={change} unavailableLabel="Previously selected channel (unavailable)" />);
  const trigger = screen.getByRole('combobox', { name: 'Destination' });
  expect(trigger).toHaveTextContent('Previously selected channel (unavailable)');
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  const search = await screen.findByRole('combobox', { name: 'Search channels' });
  expect(search).toHaveFocus();
  fireEvent.change(search, { target: { value: '#creator' } });
  expect(screen.queryByRole('option', { name: '#general' })).not.toBeInTheDocument();
  expect(screen.getByRole('option', { name: '#creator-news' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(change).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(change).toHaveBeenCalledOnce();
  expect(change).toHaveBeenCalledWith('3');
  expect(screen.queryByRole('combobox', { name: 'Search channels' })).not.toBeInTheDocument();
});

it('finds a channel by its pasted message link or by name and category', async () => {
  const change = vi.fn();
  render(<DiscordChannelPicker label="Destination" value="" onChange={change} choices={[
    { id: '100000000000000001', name: 'updates', detail: 'Staff', disabled: true },
    { id: '100000000000000002', name: 'updates', detail: 'Creators' },
  ]} />);
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Destination' }), { key: 'Enter' });
  const search = await screen.findByRole('combobox', { name: 'Search channels' });
  fireEvent.change(search, { target: { value: '<#100000000000000001>' } });
  expect(screen.getByRole('option')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(change).not.toHaveBeenCalled();
  fireEvent.change(search, { target: { value: 'https://discord.com/channels/100000000000000003/100000000000000004' } });
  expect(screen.getByRole('status')).toHaveTextContent('No matching channels');
  fireEvent.change(search, { target: { value: 'creators #updates' } });
  expect(screen.getByRole('option', { name: /Creators/ })).toBeVisible();
  fireEvent.change(search, { target: { value: 'https://discord.com/channels/100000000000000003/100000000000000002/100000000000000005' } });
  expect(screen.getByRole('option', { name: /Creators/ })).toBeVisible();
  expect(change).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(change).toHaveBeenCalledExactlyOnceWith('100000000000000002');
});

it('uses category context to distinguish duplicate names without treating the category as a choice', async () => {
  const change = vi.fn();
  const options = [
    { id: '1', name: 'updates', categoryName: 'Community' },
    { id: '2', name: 'updates', categoryName: 'Creator operations' },
  ];
  const view = render(<DiscordChannelPicker label="Destination" value="" choices={options} onChange={change} />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Destination' }));
  const search = await screen.findByRole('combobox', { name: 'Search channels' });
  expect(screen.getByRole('option', { name: '#updates', description: 'Community' })).toBeVisible();
  fireEvent.change(search, { target: { value: '#updates operations' } });
  expect(screen.getAllByRole('option')).toHaveLength(1);
  expect(screen.getByRole('option', { name: '#updates', description: 'Creator operations' })).toBeVisible();
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(change).toHaveBeenCalledExactlyOnceWith('2');
  view.rerender(<DiscordChannelPicker label="Destination" value="2" choices={options} onChange={change} />);
  expect(screen.getByRole('combobox', { name: 'Destination' })).toHaveTextContent('updates · Creator operations');
});
