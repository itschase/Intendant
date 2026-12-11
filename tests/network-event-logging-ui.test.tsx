// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NetworkEventLogging } from '../src/components/NetworkEventLogging';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('loads logging only when opened and saves the currently picked private channel', async () => {
  const source = '170000000000000001';
  const channel = '170000000000000099';
  const request = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (init?.method === 'POST') return Response.json({ settings: [{ kind: 'member_join', targetGuildId: source, channelId: channel, active: 1 }] });
    if (url.endsWith('?destination=' + source)) return Response.json({ channels: [{ id: channel, name: 'staff-only' }] });
    return Response.json({ settings: [] });
  });
  vi.stubGlobal('fetch', request);
  const view = render(<NetworkEventLogging guildId={source} csrfToken="csrf" servers={[{ id: source, name: 'Test server' }]} />);
  expect(request).not.toHaveBeenCalled();
  const panel = view.container.querySelector('details')!;
  panel.open = true;
  fireEvent(panel, new Event('toggle'));
  const picker = await screen.findByRole('combobox', { name: 'Private channel' });
  await waitFor(() => expect(picker.hasAttribute('disabled')).toBe(false));
  fireEvent.click(picker);
  fireEvent.click(await screen.findByRole('option', { name: /staff-only/ }));
  const save = within(panel).getByRole('button', { name: 'Save destination' });
  fireEvent.click(save);
  await waitFor(() => {
    const post = request.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(post).toBeTruthy();
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ kind: 'member_join', destination: { guildId: source, channelId: channel } });
  });
});
