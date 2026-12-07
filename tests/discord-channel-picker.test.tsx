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
