// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SetupView } from '@/components/SetupView';
import { FIXTURE_GUILD_DETAILS, FIXTURE_GUILDS } from '@/fixture/fixture-data';

afterEach(cleanup);

const base = FIXTURE_GUILD_DETAILS[FIXTURE_GUILDS[0].id];
const props = {
  isFixture: false,
  isRefreshing: false,
  isToggling: false,
  actionError: null,
  refreshFeedback: null,
  actionFeedback: null,
  onRefreshDiagnostics: vi.fn(),
  onToggleDiagnostics: vi.fn(),
  onRoleSetupOpened: vi.fn(),
};

const step = (heading: RegExp) => within(screen.getByText(heading).closest('li')!);

describe('Setup readiness', () => {
  it('uses the bot grant instead of summary health and links the owner to this server’s announcements', () => {
    render(
      <SetupView {...props} detail={{
        ...base,
        userAuthority: { ...base.userAuthority, authorized: true, reason: 'owner' },
        guild: { ...base.guild, diagnosticStatus: 'missing_permissions' },
        botAccess: { ...base.botAccess, hasAdministratorGrant: true },
      }} />,
    );

    expect(step(/account can manage/i).getByText('Server Owner')).toBeInTheDocument();
    expect(step(/intendant bot installed/i).getByText('Installed')).toBeInTheDocument();
    expect(step(/administrator verified/i).getByText('Verified')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View delivery issues' })).toHaveAttribute(
      'href',
      '/app/servers/' + base.guild.id + '/issues#announcement-delivery',
    );
  });

  it('shows independent bot repair for a non-owner admin without linking to owner-only delivery status', () => {
    render(
      <SetupView {...props} detail={{
        ...base,
        userAuthority: { ...base.userAuthority, authorized: true, reason: 'administrator' },
        botAccess: { ...base.botAccess, hasAdministratorGrant: false },
        module: { ...base.module, enabled: false },
      }} />,
    );

    expect(step(/account can manage/i).getByText('Administrator')).toBeInTheDocument();
    expect(step(/intendant bot installed/i).getByText('Installed')).toBeInTheDocument();
    expect(step(/administrator verified/i).getByText('Administrator required')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /enable diagnostics/i })).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'View delivery issues' })).not.toBeInTheDocument();
  });

  it('does not show cached grants or tell an unverified operator to reinstall', () => {
    const onRefreshDiagnostics = vi.fn();
    render(
      <SetupView {...props} onRefreshDiagnostics={onRefreshDiagnostics} detail={{
        ...base,
        userAuthority: { ...base.userAuthority, authorized: false, reason: 'unavailable' },
        botAccess: { ...base.botAccess, checkedAt: '2026-12-06T12:04:00Z' },
      }} />,
    );

    expect(step(/account can manage/i).getByText('Unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Not authorized')).not.toBeInTheDocument();
    expect(step(/intendant bot installed/i).getByText('Unknown')).toBeInTheDocument();
    expect(step(/administrator verified/i).getByText('Unknown')).toBeInTheDocument();
    expect(step(/intendant role at the top/i).getByText('Unknown')).toBeInTheDocument();
    expect(screen.getByText('No current permission results are available.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /add to discord|restore administrator/i })).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /enable diagnostics/i })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /run a check/i }));
    expect(onRefreshDiagnostics).toHaveBeenCalledOnce();
  });
});

describe('Setup goals', () => {
  it('switches between genuine server-scoped workspaces with their own prerequisites', () => {
    render(<SetupView {...props} detail={{ ...base, userAuthority: { ...base.userAuthority, authorized: true, reason: 'owner' } }} />);
    const goals = within(screen.getByRole('region', { name: 'What are you setting up?' }));
    const announcement = goals.getByRole('button', { name: 'Welcome and goodbye' });
    expect(announcement).toHaveAttribute('aria-pressed', 'true');
    expect(goals.getByRole('link', { name: 'Open Announcements' })).toHaveAttribute('href', '/app/servers/' + base.guild.id + '/announcements');
    fireEvent.click(goals.getByRole('button', { name: 'Server Network' }));
    expect(announcement).toHaveAttribute('aria-pressed', 'false');
    expect(goals.getByText(/its owner must approve/i)).toBeInTheDocument();
    expect(goals.getByRole('link', { name: 'Open Server Network' })).toHaveAttribute('href', '/app/servers/' + base.guild.id + '/networks');
    fireEvent.click(goals.getByRole('button', { name: 'Role Panels' }));
    expect(goals.getByText(/below its highest role/i)).toBeInTheDocument();
    expect(goals.getByRole('link', { name: 'Open Role Panels' })).toHaveAttribute('href', '/app/servers/' + base.guild.id + '/role-panels');
  });

  it('explains owner-only paths without blocking a manager from the Creator Hub draft', () => {
    const refresh = vi.fn();
    render(<SetupView {...props} onRefreshDiagnostics={refresh} detail={{ ...base,
      userAuthority: { ...base.userAuthority, authorized: true, reason: 'administrator' },
      botAccess: { ...base.botAccess, installationStatus: 'unavailable' },
    }} />);
    const goals = within(screen.getByRole('region', { name: 'What are you setting up?' }));
    expect(goals.getByText(/owner can configure/i)).toBeInTheDocument();
    expect(goals.queryByRole('link', { name: 'Open Announcements' })).not.toBeInTheDocument();
    fireEvent.click(goals.getByRole('button', { name: 'Creator Hub' }));
    expect(goals.getByText(/need a verified installation/i)).toBeInTheDocument();
    expect(goals.getByRole('link', { name: 'Open Creator Hub' })).toHaveAttribute('href', '/app/servers/' + base.guild.id + '/creator-hub');
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('Setup next step', () => {
  const next = () => within(screen.getByRole('region', { name: 'Next setup step' }));

  it('focuses the verified invite as the next action without opening it', () => {
    const onInviteOpened = vi.fn();
    render(<SetupView {...props} onInviteOpened={onInviteOpened} detail={{ ...base,
      botAccess: { ...base.botAccess, installationStatus: 'not_installed', hasAdministratorGrant: null },
      installSupport: { ...base.installSupport, canGenerateInvite: true, adminInviteUrl: 'https://discord.com/oauth2/authorize?client_id=999' },
    }} />);
    const invite = screen.getByRole('link', { name: 'Add to Discord' });
    expect(next().getByText('Install Intendant')).toBeVisible();
    fireEvent.click(next().getByRole('button', { name: 'See install options' }));
    expect(invite).toHaveFocus();
    expect(onInviteOpened).not.toHaveBeenCalled();
  });

  it('prioritizes unverified authority over cached installation and avoids invite handoffs', () => {
    render(<SetupView {...props} detail={{ ...base,
      userAuthority: { ...base.userAuthority, authorized: false, reason: 'unavailable' },
      botAccess: { ...base.botAccess, installationStatus: 'not_installed', hasAdministratorGrant: null },
    }} />);
    expect(next().getByText('Confirm your server access')).toBeVisible();
    expect(next().queryByRole('button', { name: 'See install options' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add to Discord' })).not.toBeInTheDocument();
    fireEvent.click(next().getByRole('button', { name: 'Review account access' }));
    expect(screen.getByText(/account can manage this server/i)).toHaveFocus();
  });

  it('withholds the previous successful permissions during and after a failed recheck until new evidence arrives', () => {
    const check = vi.fn();
    const view = render(<SetupView {...props} onRefreshDiagnostics={check} detail={base} />);
    fireEvent.click(next().getByRole('button', { name: 'Review role hierarchy' }));
    expect(screen.getByText(/intendant role at the top/i)).toHaveFocus();
    fireEvent.click(next().getByRole('button', { name: 'Run a check' }));
    expect(check).toHaveBeenCalledOnce();
    view.rerender(<SetupView {...props} onRefreshDiagnostics={check} detail={base} isRefreshing />);
    expect(next().getByText('Checking Discord')).toBeVisible();
    expect(next().getByRole('button', { name: 'Checking...' })).toBeDisabled();
    expect(step(/administrator verified/i).getByText('Unknown')).toBeVisible();
    view.rerender(<SetupView {...props} onRefreshDiagnostics={check} detail={base} actionError="Could not run check." />);
    expect(next().getByText('Current bot access is not verified')).toBeVisible();
    expect(step(/administrator verified/i).getByText('Unknown')).toBeVisible();
    expect(screen.getByText('No current permission results are available.')).toBeVisible();
    const checkedAt = '2026-12-07T20:30:00Z';
    const detail = { ...base, botAccess: { ...base.botAccess, checkedAt, lastSuccessfulCheckAt: checkedAt,
      roleHierarchy: { ...base.botAccess.roleHierarchy!, rolesAboveBot: 0 } } };
    view.rerender(<SetupView {...props} onRefreshDiagnostics={check} detail={detail} />);
    expect(next().getByText('Continue a setup goal')).toBeVisible();
    expect(next().getByText(/Channel access and delivery are checked in their own workspaces/)).toBeVisible();
    fireEvent.click(next().getByRole('button', { name: 'Go to setup goals' }));
    expect(screen.getByRole('heading', { name: 'What are you setting up?' })).toHaveFocus();
    expect(check).toHaveBeenCalledOnce();
  });

  it('keeps fixture verification disabled', () => {
    render(<SetupView {...props} detail={base} isFixture />);
    expect(next().getByRole('button', { name: 'Run a check (demo only)' })).toBeDisabled();
  });
});

it('opens the prioritized action from this guild’s direct Setup route in the fixture app', async () => {
  const { FixtureAppRoot } = await import('@/fixture/FixtureAppRoot');
  const initial = window.location.pathname + window.location.search + window.location.hash;
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })));
  window.history.replaceState({}, '', '/app/servers/' + base.guild.id + '/setup');
  const view = render(<FixtureAppRoot />);
  try {
    const region = within(await screen.findByRole('region', { name: 'Next setup step' }, { timeout: 6000 }));
    expect(region.getByRole('button', { name: 'Run a check (demo only)' })).toBeDisabled();
    fireEvent.click(region.getByRole('button', { name: 'Review role hierarchy' }));
    expect(screen.getByText(/intendant role at the top/i)).toHaveFocus();
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', initial);
  }
});
