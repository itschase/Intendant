// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { lazy } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DashboardRouteBoundary } from '../src/components/DashboardRouteBoundary';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('keeps navigation visible when a route chunk fails, then opens a different workspace', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const FailedPage = lazy(async () => { throw new Error('Old chunk no longer available'); });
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
  expect(screen.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
  expect(screen.queryByText('Old chunk no longer available')).toBeNull();
  view.rerender(shell('Social Alerts'));
  expect(screen.getByRole('heading', { name: 'Alert delivery history' })).toBeVisible();
});
