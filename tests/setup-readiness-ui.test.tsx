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
