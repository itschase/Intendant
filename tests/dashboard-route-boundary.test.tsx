// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { lazy } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DashboardRouteBoundary } from '../src/components/DashboardRouteBoundary';
import { loadDashboardModule } from '../src/lib/dashboard-module';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('keeps navigation visible when a route chunk fails, then opens a different workspace', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const FailedPage = lazy(() => loadDashboardModule(async () => { throw new Error('Old chunk no longer available'); }));
  const shell = (page: 'Studio' | 'Social Alerts') => (
    <>
      <nav aria-label="Workspace navigation" />
      <DashboardRouteBoundary key={page} label={page}>
        {page === 'Studio' ? <FailedPage /> : <h2>Alert delivery history</h2>}
      </DashboardRouteBoundary>
    </>
  );
  const view = render(shell('Studio'));
  expect(await screen.findByText('Could not load Studio')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Refresh page' })).toBeVisible();
  expect(screen.getByText(/unsaved changes may be lost/i)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(screen.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
  expect(screen.queryByText('Old chunk no longer available')).toBeNull();
  view.rerender(shell('Social Alerts'));
  expect(screen.getByRole('heading', { name: 'Alert delivery history' })).toBeVisible();
});

it('reopens the workspace after a render failure without reloading the app shell', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  let broken = true;
  function Workspace() {
    if (broken) throw new Error('Fixture render error');
    return <h2>Workspace recovered</h2>;
  }
  render(<><nav aria-label="Workspace navigation" /><DashboardRouteBoundary label="Diagnostics"><Workspace /></DashboardRouteBoundary></>);
  const nav = screen.getByRole('navigation', { name: 'Workspace navigation' });
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load Diagnostics');
  expect(screen.queryByRole('button', { name: 'Refresh page' })).toBeNull();
  broken = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByRole('heading', { name: 'Workspace recovered' })).toBeVisible();
  expect(screen.getByRole('navigation', { name: 'Workspace navigation' })).toBe(nav);
});

it('stops offering local retries after a repeated render failure', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  function Broken(): never { throw new Error('Still broken'); }
  render(<DashboardRouteBoundary label="Announcements"><Broken /></DashboardRouteBoundary>);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByRole('button', { name: 'Refresh page' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(screen.getByRole('alert')).not.toHaveTextContent('Still broken');
});
