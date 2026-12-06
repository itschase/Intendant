// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PaletteLibrary } from '../src/components/PaletteLibrary';

afterEach(() => { cleanup(); window.localStorage.clear(); vi.unstubAllGlobals(); });
it('saves, applies, edits and removes a fixture preset without Discord or API calls', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const onApply = vi.fn();
  const colors = { background: '#111111', foreground: '#ffffff', accent: '#336699' };
  const { container } = render(<PaletteLibrary guildId="fixture" fixture onApply={onApply}
    manage={{ colors, csrfToken: async () => '' }} />);
  const details = container.querySelector('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle', { bubbles: true }));
  expect(await screen.findByText('No saved palettes yet.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save current colors' }));
  fireEvent.change(screen.getByLabelText('Palette name'), { target: { value: 'Night' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save palette' }));
  const option = await screen.findByRole('option', { name: 'Night' });
  fireEvent.change(screen.getByLabelText('Choose a palette'), { target: { value: (option as HTMLOptionElement).value } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply colors' }));
  expect(onApply).toHaveBeenCalledExactlyOnceWith(colors);
  fireEvent.click(screen.getByRole('button', { name: 'Edit palette' }));
  fireEvent.change(screen.getByLabelText('Palette name'), { target: { value: 'Renamed' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save palette' }));
  const renamed = await screen.findByRole('option', { name: 'Renamed' });
  fireEvent.change(screen.getByLabelText('Choose a palette'), { target: { value: (renamed as HTMLOptionElement).value } });
  fireEvent.click(screen.getByRole('button', { name: 'Remove palette' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));
  await waitFor(() => expect(screen.queryByRole('option', { name: 'Renamed' })).toBeNull());
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(fetcher).not.toHaveBeenCalled();
});