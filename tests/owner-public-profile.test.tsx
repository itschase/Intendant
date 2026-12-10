// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultOwnerPublicProfile } from '../shared/site-access';
import { OwnerProfileCard } from '../src/components/OwnerProfileCard';
import { PublicSiteShell } from '../src/components/PublicSiteShell';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('opens the owner profile with an accessible control and shows only validated social links', async () => {
  render(<OwnerProfileCard profile={{ ...defaultOwnerPublicProfile(), displayName: 'Example Owner',
    bannerUrl: 'https://cdn.discordapp.com/banners/example/banner.webp',
    avatarDecorationAsset: 'a_' + 'f'.repeat(32),
    socialLinks: [{ platform: 'GitHub', label: 'Projects', href: 'https://github.com/example' },
      { platform: 'Website', label: 'Bad', href: 'javascript:alert(1)' }] }} roleLabel="Administrator" bio="Example bio" />);
  fireEvent.click(screen.getByRole('button', { name: 'View Example Owner profile' }));
  expect(await screen.findByRole('dialog', { name: 'Example Owner' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('href', 'https://github.com/example');
  expect(screen.queryByRole('link', { name: 'Bad' })).not.toBeInTheDocument();
  expect(document.querySelector('img[src*="avatar-decoration-presets"]')).toBeInTheDocument();
  expect(document.querySelector('img[src*="/banners/"]')).toBeInTheDocument();
});

it('lets the signed-in owner test the actual form without creating a pending application', async () => {
  const adapter = new FixturePreviewAdapter('master_admin', 'normal');
  const session = await adapter.getSession();
  render(<PublicSiteShell adapter={adapter} slug="/apply" session={session} theme="dark" isFixture
    onNavigate={vi.fn()} onRefreshSession={async () => session} onToggleTheme={vi.fn()} onSignOut={vi.fn()} />);
  const form = await screen.findByRole('button', { name: 'Submit test application' });
  fireEvent.change(screen.getByLabelText(/What do you want to use Intendant for/i), { target: { value: 'Test the form for a sample server' } });
  fireEvent.click(form);
  expect(await screen.findByText(/Test passed/)).toBeInTheDocument();
  expect((await adapter.getAccessStatus()).access.isMaster).toBe(true);
});

it('mounts Turnstile for an unapproved account while dashboard enforcement is off', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const baseSession = await adapter.getSession();
  const existing = await adapter.getAccessStatus();
  const access = { ...existing.access, status: 'unapplied' as const, allowed: true, gateEnabled: false, canApply: true, isMaster: false };
  const session = { ...baseSession, access, turnstileSiteKey: 'fixture-site-key' };
  vi.spyOn(adapter, 'getAccessStatus').mockResolvedValue({ ...existing, access, history: [{ id: 'own-history', status: 'denied',
    purpose: 'Previous community setup', publicReason: 'Please clarify server ownership', submittedAt: '2026-01-01T00:00:00Z', decidedAt: '2026-01-02T00:00:00Z' }] });
  const renderWidget = vi.fn(() => 'fixture-widget');
  vi.stubGlobal('turnstile', { render: renderWidget, remove: vi.fn() });

  render(<PublicSiteShell adapter={adapter} slug="/apply" session={session} theme="dark" isFixture={false}
    onNavigate={vi.fn()} onRefreshSession={async () => session} onToggleTheme={vi.fn()} onSignOut={vi.fn()} />);
  expect(await screen.findByRole('button', { name: 'Submit application' })).toBeInTheDocument();
  expect(await screen.findByRole('region', { name: 'Application history' })).toHaveTextContent('Previous community setup');
  await waitFor(() => expect(renderWidget).toHaveBeenCalledWith(expect.any(HTMLDivElement),
    expect.objectContaining({ sitekey: 'fixture-site-key', action: 'site_access_apply' })));
});
