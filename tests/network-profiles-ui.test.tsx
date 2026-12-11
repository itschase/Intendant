/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NetworkProfilesView } from '../src/components/NetworkProfilesView';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const guildId = '170000000000000010';
const sample = { networkName: 'Connected name', serverName: 'Discord guild', network: { displayName: '', description: '', accentHex: '', version: 0 },
  server: { label: '', description: '', version: 0 } };

it('keeps edits in the other form after saving and only posts the selected scope', async () => {
  const request = vi.fn<typeof fetch>((_, options) => Promise.resolve(Response.json(options?.method === 'POST'
    ? { ...sample, server: { label: 'Staff guild', description: '', version: 1 } }
    : sample)));
  vi.stubGlobal('fetch', request);
  render(<NetworkProfilesView guildId={guildId} csrfToken="fixture-csrf" />);
  const name = await screen.findByRole('textbox', { name: 'Network display name' });
  fireEvent.change(name, { target: { value: 'Unsaved network' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Server label' }), { target: { value: 'Staff guild' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save server profile' }));
  const submit = await screen.findByRole('button', { name: 'Save server profile' });
  expect(submit).toBeDisabled();
  expect(name).toHaveValue('Unsaved network');
  expect(request.mock.calls[1]).toMatchObject([
    '/api/guilds/' + guildId + '/network-profile',
    { method: 'POST', headers: { 'x-csrf-token': 'fixture-csrf' }, body: JSON.stringify({ scope: 'server', version: 0, label: 'Staff guild', description: '' }) },
  ]);
  fireEvent.change(screen.getByRole('textbox', { name: 'Brand accent' }), { target: { value: 'bad' } });
  expect(screen.getByRole('button', { name: 'Save network profile' })).toBeDisabled();
});
