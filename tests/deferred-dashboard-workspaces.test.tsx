// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import App from '../src/App';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { FIXTURE_GUILDS } from '../src/fixture/fixture-data';

const serverId = FIXTURE_GUILDS[0].id;
beforeAll(() => {
  window.matchMedia = vi.fn((media: string) => ({
    matches: false, media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState({}, '', '/');
  vi.restoreAllMocks();
});

it.each([
  ['activity', /Activity/i],
  ['appearance', /Appearance/i],
  ['members', /Members/i],
  ['moderation', /Moderation/i],
  ['notifications', /Notifications/i],
  ['roles', /Roles & Permissions/i],
  ['stats', /^Stats$/i],
  ['statistics-channels', /Statistics Channels/i],
])('opens the deferred %s workspace directly without loading either editor', async (slug, title) => {
  history.replaceState({}, '', '/app/servers/' + serverId + '/' + slug);
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const studio = vi.spyOn(adapter, 'getEmbedsWorkspace');
  const socials = vi.spyOn(adapter, 'getSocialWorkspace');
  render(<App adapter={adapter} />);
  expect(await screen.findByRole('heading', { name: title, level: 1 }, { timeout: 5000 })).toBeVisible();
  expect(studio).not.toHaveBeenCalled();
  expect(socials).not.toHaveBeenCalled();
});
