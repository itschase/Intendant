// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PublicSiteShell } from '../src/components/PublicSiteShell';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it('reports a cold API failure without substituting a starter site, and supports an explicit retry', async () => {
  const adapter = new FixturePreviewAdapter('signed_out', 'normal');
  const published = await adapter.getPublicSite();
  vi.spyOn(adapter, 'getPublicSite').mockRejectedValueOnce(new Error('Synthetic backend outage')).mockResolvedValue(published);
  render(<PublicSiteShell adapter={adapter} slug="/" session={null} theme="dark" isFixture
    onNavigate={vi.fn()} onRefreshSession={async () => null} onToggleTheme={vi.fn()} onSignOut={vi.fn()} />);
  expect(await screen.findByText('Public pages could not be loaded')).toBeInTheDocument();
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry public pages' }));
  expect((await screen.findAllByRole('link', { name: 'Features' })).length).toBeGreaterThan(0);
  expect(screen.queryByText('Public pages could not be loaded')).not.toBeInTheDocument();
});
