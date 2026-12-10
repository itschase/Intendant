// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultOwnerPublicProfile } from '../shared/site-access';
import { OwnerProfileCard } from '../src/components/OwnerProfileCard';
import { PublicSiteShell } from '../src/components/PublicSiteShell';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

afterEach(cleanup);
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
