// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import App from '../src/App';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { FIXTURE_GUILDS } from '../src/fixture/fixture-data';
import { AdapterError } from '../src/lib/data-adapter';

beforeAll(() => {
  window.matchMedia = vi.fn((media: string) => ({ matches: false, media, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState({}, '', '/');
  vi.restoreAllMocks();
});

it('keeps the sender draft on a rejected save and clears it only after a confirmed write', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const save = vi.spyOn(adapter, 'saveSenderProfile').mockRejectedValueOnce(
    new AdapterError(409, 'SENDER_PROFILE_NOT_SAVED', 'Refresh sender identities and choose a webhook in this server.'),
  );
  history.replaceState({}, '', '/app/servers/' + FIXTURE_GUILDS[0].id + '/appearance');
  render(<App adapter={adapter} />);
  const name = await screen.findByRole('textbox', { name: 'Sender display name' }, { timeout: 5000 });
  const url = screen.getByRole('textbox', { name: 'Webhook avatar URL' });
  fireEvent.change(name, { target: { value: 'Test identity' } });
  fireEvent.change(url, { target: { value: 'https://cdn.example.com/avatar.webp' } });
  fireEvent.click(screen.getByRole('button', { name: /^Add$/ }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Refresh sender identities'));
  expect(name).toHaveValue('Test identity');
  expect(url).toHaveValue('https://cdn.example.com/avatar.webp');
  fireEvent.click(screen.getByRole('button', { name: /^Add$/ }));
  await waitFor(() => expect(name).toHaveValue(''));
  expect(save).toHaveBeenCalledTimes(2);
  expect(url).toHaveValue('');
});
