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

it('keeps Color Roles and Creator Hub addressable in the same dashboard', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
  const guild = FIXTURE_GUILDS[0];
  window.history.replaceState({}, '', '/app/servers/' + guild.id + '/role-panels/color-roles');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<App adapter={adapter} />);
  const colorRoles = await screen.findByRole('tab', { name: 'Color roles' }, { timeout: 8000 });
  expect(colorRoles.getAttribute('aria-selected')).toBe('true');
  expect(document.title).toBe('Intendant | Color Roles');
  fireEvent.click(screen.getByRole('button', { name: 'Creator Hub' }));
  expect(await screen.findByRole('heading', { name: 'Creator Hub' }, { timeout: 8000 })).toBeTruthy();
  expect(document.title).toBe('Intendant | Creator Hub');
  fireEvent.click(screen.getByRole('button', { name: 'Role Panels' }));
  const option = await screen.findByRole('tab', { name: 'Color roles' }, { timeout: 8000 });
  fireEvent.keyDown(option, { key: 'Enter' });
  await waitFor(() => expect(document.title).toBe('Intendant | Color Roles'));
  expect(window.location.search).toContain('panelTab=color-roles');
  expect(fetcher).not.toHaveBeenCalled();
});

it('opens Color Roles directly from Roles & Permissions, without updating any Discord setting', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
  const guild = FIXTURE_GUILDS[0];
  window.history.replaceState({}, '', '/app/servers/' + guild.id + '/roles');
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<App adapter={new FixturePreviewAdapter('dual_operator', 'normal')} />);
  fireEvent.keyDown(await screen.findByRole('button', { name: 'Related workspaces' }, { timeout: 8000 }), { key: 'Enter' });
  const shortcut = await screen.findByRole('menuitem', { name: 'Set up color roles' });
  expect(shortcut.getAttribute('href')).toBe('/app/servers/' + guild.id + '/role-panels?panelTab=color-roles');
  fireEvent.click(shortcut);
  await waitFor(() => expect(document.title).toBe('Intendant | Color Roles'));
  expect(fetcher).not.toHaveBeenCalled();
});
