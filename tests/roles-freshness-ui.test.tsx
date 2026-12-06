// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RolesPermissionsView } from '@/components/RolesPermissionsView';
import { FIXTURE_GUILDS, FIXTURE_GUILD_ROLES } from '@/fixture/fixture-data';
import { formatLocalTime } from '@/lib/audit-format';

const alder = FIXTURE_GUILD_ROLES[FIXTURE_GUILDS[0].id];
const birch = FIXTURE_GUILD_ROLES[FIXTURE_GUILDS[1].id];
const base = {
  guildName: alder.guild.name,
  rolesData: alder,
  loading: false,
  isRefreshing: false,
  error: null,
  isFixture: false,
  onRefresh: () => {},
  onNavigateSetup: () => {},
};

beforeEach(() => {
  vi.stubGlobal('innerWidth', 1300);
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Roles & Permissions freshness', () => {
  it('shows the observed role timestamp and limits verified channel coverage', () => {
    render(<RolesPermissionsView {...base} />);
    const status = within(screen.getByRole('status'));
    expect(status.getByText('Roles observed')).toBeInTheDocument();
    expect(status.getByText(formatLocalTime(alder.checkedAt))).toBeInTheDocument();
    expect(screen.getByText('Partial (6 visible)')).toBeInTheDocument();
    const details = within(screen.getByRole('complementary', { name: 'Selected role details' }));
    expect(details.getByText('Above bot role')).toBeInTheDocument();
    expect(details.getByText(/does not establish effective member access/i)).toBeInTheDocument();
  });

  it('keeps the earlier result read-only and clearly marked while checking and after refresh failure', () => {
    const onRefresh = vi.fn();
    const { rerender } = render(<RolesPermissionsView {...base} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByRole('button', { name: /moderator/i }));
    expect(screen.getByText('#announcements')).toBeInTheDocument();
    rerender(<RolesPermissionsView {...base} onRefresh={onRefresh} loading />);
    expect(screen.getByText('Checking Discord')).toBeInTheDocument();
    expect(screen.getByText(/showing the previous read-only result while Discord/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /refreshing/i })).toBeDisabled();

    rerender(<RolesPermissionsView {...base} onRefresh={onRefresh} error="Discord is temporarily unavailable." />);
    expect(screen.getByText('Previous observation')).toBeInTheDocument();
    expect(screen.queryByText('Roles observed')).not.toBeInTheDocument();
    expect(screen.getByText('Previously granted')).toBeInTheDocument();
    expect(screen.queryByText('#announcements')).not.toBeInTheDocument();
    expect(screen.getByText(/channel details are hidden until Discord verifies/i)).toBeInTheDocument();
    expect(screen.getByText(/current role and channel access could not be confirmed/i)).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Selected role details' })).toHaveTextContent(
      'Previous role observation. Current permissions have not been confirmed.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Refresh roles' }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it('does not pass off a historic diagnostic as a role result when the provider is unavailable', () => {
    const checkedAt = '2026-12-06T09:30:00Z';
    render(
      <RolesPermissionsView {...base} rolesData={{
        ...alder,
        checkedAt,
        installationStatus: 'unavailable',
        rateLimited: true,
        retryAfterSeconds: 15,
        statusMessage: 'Wait for Discord before checking again.',
      }} />,
    );
    const status = within(screen.getByRole('status'));
    expect(status.getByText('Roles unavailable')).toBeInTheDocument();
    expect(status.getByText('Latest attempt:')).toBeInTheDocument();
    expect(status.getByText(formatLocalTime(checkedAt))).toBeInTheDocument();
    expect(status.queryByText(formatLocalTime(alder.lastSuccessfulCheckAt))).not.toBeInTheDocument();
    expect(screen.getByText('Retry in about 15 seconds.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Discord role hierarchy list' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Intendant is not installed/i)).not.toBeInTheDocument();
  });

  it('separates unknown channel coverage from missing bot permission, and hides roles when authority is unverified', () => {
    const unknownBot = { ...birch, botRoleContext: { ...birch.botRoleContext, botHasManageRoles: null } };
    const { rerender } = render(<RolesPermissionsView {...base} rolesData={unknownBot} />);
    expect(screen.getByText('Roles observed')).toBeInTheDocument();
    expect(screen.getByText(/did not confirm whether the bot has Manage Roles/i)).toBeInTheDocument();
    expect(screen.getByText('Channel overwrites were not verified')).toBeInTheDocument();
    expect(screen.queryByText('No overwrites for this role', { exact: false })).not.toBeInTheDocument();

    rerender(<RolesPermissionsView {...base} rolesData={{
      ...unknownBot,
      userAuthority: { ...birch.userAuthority, authorized: false, reason: 'unavailable' },
    }} />);
    expect(screen.getByText('Server access not verified')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Discord role hierarchy list' })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Selected role details' })).not.toBeInTheDocument();
  });
});
