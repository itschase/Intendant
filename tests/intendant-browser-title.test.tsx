// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { FIXTURE_GUILDS } from '../src/fixture/fixture-data';

afterEach(() => {
  cleanup();
  window.history.replaceState({}, '', '/');
  document.title = '';
  vi.unstubAllGlobals();
});

it('uses short workspace titles on direct links, navigation, and account home', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
  const guild = FIXTURE_GUILDS[0];
  window.history.replaceState({}, '', '/app/servers/' + guild.id + '/creator-hub');
  render(<App adapter={new FixturePreviewAdapter('dual_operator', 'normal')} />);
  expect(await screen.findByRole('heading', { name: 'Creator Hub' }, { timeout: 8000 })).toBeTruthy();
  expect(document.title).toBe('Intendant | Creator Hub');
  fireEvent.click(screen.getByRole('button', { name: 'Embed Studio' }));
  await waitFor(() => expect(document.title).toBe('Intendant | Embed Studio'));
  fireEvent.click(screen.getAllByRole('link', { name: 'Intendant home' })[0]);
  await waitFor(() => expect(document.title).toBe('Intendant'));
});
