// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ManagedMessages } from '@/components/ManagedMessages';

afterEach(cleanup);

it('finds a managed message by task and opens its owning workspace', () => {
  const open = vi.fn();
  render(<ManagedMessages onOpen={open} />);
  const search = screen.getByRole('textbox', { name: 'Find a managed message' });
  fireEvent.change(search, { target: { value: 'TiKToK covers' } });
  const creatorHub = screen.getByRole('button', { name: 'Open Creator Hub' });
  expect(screen.queryByRole('button', { name: 'Open Social Alerts' })).toBeNull();
  fireEvent.click(creatorHub);
  expect(open).toHaveBeenCalledExactlyOnceWith('creator-hub', creatorHub);
  fireEvent.change(search, { target: { value: 'no matching message' } });
  expect(screen.getByRole('status').textContent).toContain('No managed messages match');
  fireEvent.click(screen.getByRole('button', { name: 'Clear managed message search' }));
  expect(document.activeElement).toBe(search);
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2);
  expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(6);
});
