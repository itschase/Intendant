// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SetupView } from '@/components/SetupView';
import { FIXTURE_GUILD_DETAILS, FIXTURE_GUILDS } from '@/fixture/fixture-data';
import { buildSetupPlan, formatSetupPlan, readSetupPlan } from '@/lib/setup-plan';

const base = FIXTURE_GUILD_DETAILS[FIXTURE_GUILDS[0].id];
const owner = { ...base, userAuthority: { ...base.userAuthority, authorized: true, reason: 'owner' as const } };
const props = {
  accountId: 'plan-operator-a',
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

const plan = () => within(screen.getByRole('region', { name: 'Setup plan' }));
const goals = () => within(screen.getByRole('group', { name: 'Setup goals' }));
const priorities = () => within(plan().getByRole('list', { name: 'Setup plan priorities' })).getAllByRole('listitem');
const headingFor = (row: HTMLElement) => within(row).getByRole('heading');
function add(title: string) {
  fireEvent.click(goals().getByRole('button', { name: title }));
  fireEvent.click(plan().getByRole('button', { name: 'Add to plan: ' + title }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  window.localStorage.clear();
});

it('resumes an ordered plan and uses the same per-goal progress and direct workspace links', () => {
  const view = render(<SetupView {...props} detail={owner} />);
  add('Welcome and goodbye');
  add('Creator Hub');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Add your creator profiles' }));
  fireEvent.click(plan().getByRole('button', { name: 'Move Creator Hub up' }));
  expect(headingFor(priorities()[0])).toHaveTextContent('Creator Hub');
  expect(headingFor(priorities()[0])).toHaveFocus();
  expect(plan().getByText('Up next: Creator Hub')).toBeVisible();
  expect(plan().getByText('Next checklist item: Review the hub preview')).toBeVisible();
  expect(plan().getByRole('link', { name: 'Open Creator Hub' })).toHaveAttribute('href', '/app/servers/' + owner.guild.id + '/creator-hub');
  view.unmount();

  render(<SetupView {...props} detail={owner} />);
  expect(headingFor(priorities()[0])).toHaveTextContent('Creator Hub');
  expect(plan().getByRole('button', { name: 'Added to plan: Creator Hub' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(plan().getByRole('button', { name: 'Review checklist for Welcome and goodbye' }));
  expect(goals().getByRole('button', { name: 'Welcome and goodbye' })).toHaveFocus();
  fireEvent.click(plan().getByRole('button', { name: 'Remove Creator Hub from plan' }));
  expect(headingFor(priorities()[0])).toHaveFocus();
  fireEvent.click(goals().getByRole('button', { name: 'Creator Hub' }));
  expect(screen.getByRole('checkbox', { name: 'Add your creator profiles' })).toBeChecked();
  expect(props.onRefreshDiagnostics).not.toHaveBeenCalled();
  expect(props.onToggleDiagnostics).not.toHaveBeenCalled();
});

it('never turns a personal checklist or cached permissions into confirmed feature readiness', () => {
  const view = render(<SetupView {...props} detail={owner} />);
  add('Role Panels');
  add('Creator Hub');
  expect(within(priorities()[0]).getByText('Role order needs review')).toBeVisible();
  expect(within(priorities()[1]).getByText('Verify in workspace')).toBeVisible();
  fireEvent.click(within(priorities()[0]).getByRole('button', { name: 'Review role order' }));
  expect(screen.getByText(/intendant role at the top/i)).toHaveFocus();

  view.rerender(<SetupView {...props} detail={owner} isRefreshing />);
  expect(plan().getAllByText('Access not verified')).toHaveLength(2);
  expect(plan().queryByText('Verify in workspace')).not.toBeInTheDocument();
  fireEvent.click(within(priorities()[1]).getByRole('button', { name: 'Review bot access' }));
  expect(screen.getByRole('heading', { name: 'Next setup step' })).toHaveFocus();
  expect(props.onRefreshDiagnostics).not.toHaveBeenCalled();

  view.rerender(<SetupView {...props} detail={{ ...owner, botAccess: { ...owner.botAccess, installationStatus: 'not_installed' } }} />);
  expect(plan().getAllByText('Bot not installed')).toHaveLength(2);
});

it('isolates priorities by operator, server, and fixture, and hides controls after authority loss', () => {
  const view = render(<SetupView {...props} detail={owner} />);
  add('Welcome and goodbye');
  view.rerender(<SetupView {...props} detail={owner} accountId="operator-b" />);
  expect(plan().queryByRole('list')).not.toBeInTheDocument();
  view.rerender(<SetupView {...props} detail={{ ...owner, guild: FIXTURE_GUILDS[1] }} />);
  expect(plan().queryByRole('list')).not.toBeInTheDocument();
  view.rerender(<SetupView {...props} detail={owner} isFixture />);
  expect(plan().queryByRole('list')).not.toBeInTheDocument();
  view.rerender(<SetupView {...props} detail={{ ...owner, userAuthority: { ...owner.userAuthority, authorized: false, reason: 'revoked_or_missing' } }} />);
  expect(screen.queryByRole('region', { name: 'Setup plan' })).not.toBeInTheDocument();
  view.rerender(<SetupView {...props} detail={{ ...owner, userAuthority: { ...owner.userAuthority, reason: 'administrator' } }} />);
  expect(plan().getByText('Owner needed')).toBeVisible();
  expect(plan().queryByRole('link')).not.toBeInTheDocument();
  fireEvent.click(goals().getByRole('button', { name: 'Role Panels' }));
  expect(plan().getByRole('button', { name: 'Add to plan: Role Panels' })).toHaveAttribute('aria-disabled', 'true');
});

it('offers a scoped handoff with no identifiers or real actions and falls back to selecting the text', async () => {
  render(<SetupView {...props} detail={owner} />);
  add('Welcome and goodbye');
  fireEvent.click(plan().getByRole('button', { name: 'Share plan' }));
  const share = within(screen.getByRole('dialog', { name: 'Share setup plan' }));
  const value = share.getByRole<HTMLTextAreaElement>('textbox', { name: 'Setup plan text' });
  expect(value.value).toContain('Welcome and goodbye (0/3 checked)');
  expect(value.value).toContain('Verify Discord access and delivery');
  expect(value.value).not.toContain(owner.guild.id);
  expect(value.value).not.toContain(owner.guild.name);
  expect(value.value).not.toContain(props.accountId);
  fireEvent.click(share.getByRole('button', { name: 'Copy plan' }));
  expect(await share.findByText(/Text selected/)).toBeVisible();
  expect(value).toHaveFocus();
  expect(value.selectionEnd).toBe(value.value.length);
});

it('validates stored priorities and keeps personal progress separate from readiness evidence', () => {
  window.localStorage.setItem('setup-test', JSON.stringify(['roles', 'network', 'roles', 'fake', {}, 'creator']));
  expect(readSetupPlan('setup-test')).toEqual(['roles', 'network', 'creator']);
  window.localStorage.setItem('setup-test', JSON.stringify(Array.from({ length: 500 }, () => 'roles')));
  expect(readSetupPlan('setup-test')).toEqual([]);
  const rows = buildSetupPlan(['roles'], { roles: [0, 1, 2] }, {
    isOwner: false, installation: 'installed', administrator: true, rolesAboveBot: 0,
  });
  expect(rows[0]).toMatchObject({ done: 3, status: 'owner-needed' });
  expect(formatSetupPlan(rows)).not.toContain('3/3');
  expect(formatSetupPlan(rows)).toContain('Ask the server owner');
});

it('runs from the actual fixture Setup entry point without enabling Discord checks', async () => {
  const { FixtureAppRoot } = await import('@/fixture/FixtureAppRoot');
  const initial = window.location.pathname + window.location.search + window.location.hash;
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
  window.history.replaceState({}, '', '/app/servers/' + base.guild.id + '/setup');
  const view = render(<FixtureAppRoot />);
  try {
    expect(await screen.findByRole('region', { name: 'Setup plan' }, { timeout: 6000 })).toBeVisible();
    add('Creator Hub');
    expect(plan().getByText('Up next: Creator Hub')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Run a check (demo only)' })).toBeDisabled();
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', initial);
  }
});

it('keeps plan changes usable but does not claim persistence when storage is blocked', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  render(<SetupView {...props} detail={owner} />);
  add('Creator Hub');
  expect(plan().getByRole('alert')).toHaveTextContent('could not save the plan');
  expect(plan().getByText('Kept for this visit only.')).toBeVisible();
  expect(plan().getByText('Up next: Creator Hub')).toBeVisible();
});
