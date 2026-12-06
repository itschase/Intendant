// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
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

const breakdown = () => within(screen.getByRole('region', { name: 'Bot permissions breakdown' }));

describe('Setup permission scope', () => {
  it('separates successful server-level checks from posting access and links to the scoped inspection', () => {
    render(<SetupView {...props} detail={{
      ...base,
      userAuthority: { ...base.userAuthority, authorized: true, reason: 'manage_guild' },
    }} />);

    const section = breakdown();
    expect(section.getByText(/does not verify channel overwrites or confirm that the bot can post/i)).toBeInTheDocument();
    expect(section.getByText(/does not determine a specific member’s effective access/i)).toBeInTheDocument();
    expect(section.getByRole('link', { name: 'Open Roles & Permissions' })).toHaveAttribute(
      'href', '/app/servers/' + base.guild.id + '/roles',
    );
    expect(props.onRefreshDiagnostics).not.toHaveBeenCalled();
  });

  it('keeps the scope visible without implying readiness when the bot observation is stale', () => {
    render(<SetupView {...props} detail={{
      ...base,
      botAccess: { ...base.botAccess, checkedAt: '2026-12-06T14:03:00Z' },
    }} />);
    const section = breakdown();
    expect(section.getByText(/server-level permissions/i)).toBeInTheDocument();
    expect(section.getByText('No current permission results are available.')).toBeInTheDocument();
    expect(section.queryByRole('link', { name: 'Open Roles & Permissions' })).not.toBeInTheDocument();
  });

  it('does not offer the role inspection shortcut when the operator is not authorized', () => {
    render(<SetupView {...props} detail={{
      ...base,
      userAuthority: { ...base.userAuthority, authorized: false, reason: 'revoked_or_missing' },
    }} />);
    expect(breakdown().queryByRole('link', { name: 'Open Roles & Permissions' })).not.toBeInTheDocument();
  });
});
