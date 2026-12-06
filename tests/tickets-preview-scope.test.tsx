// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { FixtureAppRoot } from '@/fixture/FixtureAppRoot';
import { FIXTURE_GUILDS } from '@/fixture/fixture-data';

beforeAll(() => {
  window.matchMedia = vi.fn((media: string) => ({
    matches: false, media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  }));
  Element.prototype.scrollIntoView ??= vi.fn();
  HTMLElement.prototype.hasPointerCapture ??= () => false;
  HTMLElement.prototype.releasePointerCapture ??= vi.fn();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
});

const button = { name: /^Example ticket queue$/i };

it('exposes the example queue only in a verified selected fixture workspace', async () => {
  window.history.replaceState({}, '', '/app');
  render(<FixtureAppRoot />);
  await screen.findByRole('heading', { name: 'Your servers' });
  expect(screen.queryByRole('button', button)).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('link', { name: /Alder Community/ }));
  const open = await screen.findByRole('button', button);
  expect(open).toBeVisible();
});

it('does not expose the fixture queue when server access is denied', async () => {
  window.history.replaceState({}, '', '/app/servers/' + FIXTURE_GUILDS[0].id + '/overview');
  render(<FixtureAppRoot />);
  await screen.findByRole('button', button);
  fireEvent.click(screen.getByRole('button', { name: 'Access denied' }));
  await screen.findByText(/access revoked or missing|server access denied/i);
  expect(screen.queryByRole('button', button)).not.toBeInTheDocument();
});
